import datetime as dt

import pytest

from firesim import fires_clean as F
from firesim.paths import CONTOURS, POINTS


def row(order, id_="1-2000-07-01", commune="AJACCIO", heure="12:00", source="DDT2A", cause="0", surface=1.0, **kw):
    return {"ID_DDT2A": id_, "COMMUNE": commune, "HEURE_FEU": heure, "SOURCE": source,
            "CAUSE": cause, "SURFACE": surface, "_order": order, **kw}


def test_identical_rows_merged():
    kept, c = F.dedup_points([row(0), row(1)])
    assert len(kept) == 1 and c["groups_identical"] == 1 and c["dropped"] == 1
    assert kept[0]["_n_merged"] == 2


def test_different_commune_or_hour_are_distinct_fires():
    kept, c = F.dedup_points([row(0), row(1, commune="FOCE"), row(2, heure="13:00")])
    assert len(kept) == 3 and c["id_groups_kept_as_distinct_fires"] == 1


@pytest.mark.parametrize("loser,winner", [
    (row(0, source="PROMETHEE"), row(1, source="DDT2A")),
    (row(0, source="OPENDFCI2A"), row(1, source="ONF")),
    (row(0, cause="0"), row(1, cause="3")),
    (row(0, surface=0.0), row(1, surface=0.5)),
])
def test_survival_rule_order(loser, winner):
    kept, c = F.dedup_points([loser, winner])
    assert len(kept) == 1 and c["groups_survival_rule"] == 1
    assert kept[0]["_order"] == winner["_order"]


def test_survival_rule_source_beats_cause_and_tie_keeps_first():
    kept, _ = F.dedup_points([row(0, source="PROMETHEE", cause="3"), row(1, source="DDT2A", cause="0")])
    assert kept[0]["_order"] == 1
    kept, _ = F.dedup_points([row(0, LIEU_DIT="A"), row(1, LIEU_DIT="B")])
    assert kept[0]["_order"] == 0


def test_parse_date_invalid_is_none():
    assert F.parse_date("2015-07-01") == dt.date(2015, 7, 1)
    assert F.parse_date("2016-00-00") is None


def test_contour_parts_grouped_by_composite_key():
    recs = [{"ID_DDT2A": "1", "COMMUNE": "A", "HEURE_FEU": "10:00"},
            {"ID_DDT2A": "1", "COMMUNE": "A", "HEURE_FEU": "10:00"},
            {"ID_DDT2A": "1", "COMMUNE": "A", "HEURE_FEU": "10:05"}]
    assert sorted(len(v) for v in F.group_contour_parts(recs).values()) == [1, 2]


real = pytest.mark.skipif(not (POINTS.with_suffix(".shp").exists() and CONTOURS.with_suffix(".shp").exists()),
                          reason="donnees brutes project-fire-force absentes (FIRE_FORCE_DATA)")


@real
def test_real_points_match_cleaning_plan_counts():
    df = F.load_points()
    rep = F.CLEANING_REPORT["points"]
    assert rep["total"] == {"raw_rows": 22_699, "kept": 22_080, "dropped": 619}
    s02 = rep["S02 1990-2024"]
    assert (s02["raw_rows"], s02["kept"], s02["id_groups_kept_as_distinct_fires"]) == (13_191, 12_574, 27)
    assert s02["groups_survival_rule"] == 77
    assert len(df) == 22_080 and df["fire_id"].is_unique
    assert len(F.load_points(include_s01=False)) == 12_574
    assert (df["surface_unite_source"] == "m2").sum() == rep["surface_m2_to_ha_rows"] == 3_189
    assert df.loc[df["surface_unite_source"] == "m2", "area_ha"].max() < 1_000


@real
def test_real_contours_one_row_per_fire():
    c = F.load_contours()
    assert len(c) == 1_376 and c["fire_id"].is_unique
    pv = c[c["id_ddt2a"] == "1025-1994-08-12"].iloc[0]
    assert pv["n_parts"] == 2 and round(pv["area_ha"], 2) == 8_204.13
    lon, lat = c["geometry"].iloc[0].centroid.coords[0]
    assert 8 < lon < 10 and 41 < lat < 43
