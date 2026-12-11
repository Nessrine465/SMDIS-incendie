"""Tableau de bord Streamlit — Objectif A et ses KPI (SDIS 2A, feux de foret).

Ne lit que dashboard/data/kpis.json (produit par build_kpis.py a partir des sorties
existantes de sim/) : aucune valeur n'est recalculee ou inventee ici.

Lancer :
    pip install -r dashboard/requirements.txt
    streamlit run dashboard/app.py
"""
import json
import html
import pathlib

import altair as alt
import pandas as pd
import pydeck as pdk
import streamlit as st

COLOR_BAD = "#C0392B"
COLOR_NEUTRAL = "#8A8A8A"


def grouped_bar_chart(df, x_col, series_col, y_col, color_map, title=""):
    """Barres groupees avec etiquette de valeur, pour comparer deux series cote a
    cote (ex. % territoire vs % feux reels) en un coup d'oeil."""
    base = alt.Chart(df, width=190, height=220).encode(
        x=alt.X(f"{series_col}:N", title=None, axis=alt.Axis(labelAngle=0)),
        y=alt.Y(f"{y_col}:Q", title=None, axis=alt.Axis(labels=False, grid=False)),
    )
    bars = base.mark_bar().encode(
        color=alt.Color(f"{series_col}:N", scale=alt.Scale(domain=list(color_map.keys()), range=list(color_map.values())), legend=alt.Legend(title=None, orient="bottom"))
    )
    labels = base.mark_text(dy=16, fontSize=15, fontWeight="bold", color="white").encode(
        text=alt.Text(f"{y_col}:Q", format=".1f")
    )
    chart = (bars + labels).facet(
        column=alt.Column(f"{x_col}:N", title=None, header=alt.Header(labelFontSize=14, labelFontWeight="bold"))
    ).properties(title=title)
    _, chart_col, _ = st.columns([1, 1.4, 1])
    with chart_col:
        st.altair_chart(chart, use_container_width=False)

DATA_PATH = pathlib.Path(__file__).resolve().parent / "data" / "kpis.json"
HOME_IMAGE_PATH = pathlib.Path(__file__).resolve().parent / "assets" / "carte-simulation-corse.jpeg"

st.set_page_config(page_title="SMDIS — Feux de forêt en Corse", layout="wide")


@st.cache_data
def load_data():
    if not DATA_PATH.exists():
        return None
    return json.loads(DATA_PATH.read_text())


data = load_data()

st.markdown("""
<style>
.sidebar-brand { padding:4px 0 20px; margin-bottom:22px;
    border-bottom:1px solid rgba(128,128,128,.25); }
.sidebar-brand strong { display:block; font-size:1.55rem; line-height:1.1; }
.sidebar-brand small { display:block; font-size:.78rem; opacity:.7; margin-top:5px; }
section[data-testid="stSidebar"] div[role="radiogroup"] { gap:8px; }
section[data-testid="stSidebar"] div[role="radiogroup"] label {
    border:1px solid rgba(128,128,128,.24); border-radius:10px;
    background:rgba(128,128,128,.06); padding:10px 12px; margin:0;
}
section[data-testid="stSidebar"] div[role="radiogroup"] label:has(input:checked) {
    border-color:rgba(43,138,120,.75); background:rgba(43,138,120,.16);
}
</style>
""", unsafe_allow_html=True)
st.sidebar.markdown(
    '<div class="sidebar-brand"><strong>SMDIS</strong>'
    '<small>Feux de forêt · Corse-du-Sud</small></div>',
    unsafe_allow_html=True,
)
page = st.sidebar.radio("Navigation", ["Accueil", "Tableau de bord"], key="page", label_visibility="collapsed")

if page == "Accueil":
    st.caption("CORSE-DU-SUD · PRÉPARATION DE LA SAISON 2027")
    st.title("SMDIS — Feux de forêt en Corse")
    st.markdown(
        "Un outil d'aide à la décision qui réunit données historiques, couverture du territoire "
        "et simulation pour préparer la réponse aux incendies."
    )
    st.divider()

    problem_col, objective_col = st.columns(2, gap="large")
    with problem_col:
        with st.container(border=True):
            st.subheader("La problématique")
            st.write(
                "Comment repérer les zones et périodes les plus exposées et engager les bons moyens "
                "au bon moment face aux feux de forêt en Corse-du-Sud ?"
            )
    with objective_col:
        with st.container(border=True):
            st.subheader("L'objectif")
            st.write(
                "Réduire la surface brûlée par chaque feu grâce à une meilleure vision de la situation, "
                "une réponse plus rapide et une stratégie de lutte adaptée."
            )

    st.subheader("Le territoire en un regard")
    _, image_col, _ = st.columns([1, 1.5, 1])
    with image_col:
        st.image(
            str(HOME_IMAGE_PATH),
            caption="Aperçu de la carte de simulation SMDIS en Corse-du-Sud.",
            width="stretch",
        )

    st.divider()
    st.markdown("**Équipe projet**")
    st.write("Nessrine Bouzrina · Ahmed Ouassim Menad · Yassine El Karimi · Ahmed Mokni")
    st.stop()

st.title("SDIS 2A — Pilotage par l'objectif")

KPI_TILE_CSS = """
<style>
.overview-objective {
    border: 1px solid rgba(43,138,120,.32); border-left: 4px solid #2b8a78;
    border-radius: 12px; padding: 18px 22px; margin: 12px 0 24px;
    background: rgba(43,138,120,.07);
}
.overview-kicker {
    color: #2b8a78; font-size: .78rem; font-weight: 700;
    letter-spacing: .08em; text-transform: uppercase; margin-bottom: 8px;
}
.overview-objective p { font-size: 1.08rem; line-height: 1.55; margin: 0; }
.overview-grid {
    display: grid; grid-template-columns: repeat(3, minmax(0, 1fr));
    gap: 16px; margin: 12px 0 16px;
}
.overview-card {
    min-width: 0; border: 1px solid rgba(128,128,128,.25);
    border-radius: 12px; padding: 20px; background: rgba(128,128,128,.06);
}
.overview-card-title { font-size: .88rem; font-weight: 600; opacity: .8; }
.overview-card-value {
    color: #2b8a78; font-size: clamp(1.7rem, 2.5vw, 2.4rem);
    font-weight: 700; line-height: 1.2; margin: 12px 0 8px;
}
.overview-card-note { font-size: .9rem; line-height: 1.4; opacity: .8; }
@media (max-width: 850px) {
    .overview-grid { grid-template-columns: 1fr; }
}
.kpi-row { display:flex; flex-wrap:wrap; gap:12px; margin:8px 0 16px 0; }
.kpi-tile {
    flex:1 1 220px; border-radius:10px; padding:18px 16px; background:#ffffff;
    border:1px solid rgba(11,11,11,0.10);
}
.kpi-value { font-size:40px; font-weight:600; line-height:1.1; font-family:system-ui,-apple-system,"Segoe UI",sans-serif; }
.kpi-label { font-size:13px; color:#666666; margin-top:6px; font-family:system-ui,-apple-system,"Segoe UI",sans-serif; }
.kpi-tile.neutral .kpi-value { color:#191919; }
.kpi-tile.good { border-color:#0aac23; }
.kpi-tile.good .kpi-value { color:#0aac23; }
.kpi-tile.warning { border-color:#fbb315; }
.kpi-tile.warning .kpi-value { color:#191919; }
.kpi-tile.critical { border-color:#dc3c3d; }
.kpi-tile.critical .kpi-value { color:#dc3c3d; }
@media (prefers-color-scheme: dark) {
    .kpi-tile { background:#191919; border-color:rgba(255,255,255,0.10); }
    .kpi-label { color:#9c9c9c; }
    .kpi-tile.neutral .kpi-value { color:#efefef; }
    .kpi-tile.good .kpi-value { color:#0aac23; }
    .kpi-tile.warning .kpi-value { color:#efefef; }
    .kpi-tile.critical .kpi-value { color:#eb6263; }
}
</style>
"""
st.markdown(KPI_TILE_CSS, unsafe_allow_html=True)

if data is None:
    st.error(
        f"Fichier introuvable : `{DATA_PATH}`. Generez-le d'abord avec :\n\n"
        "`sim/.venv/bin/python dashboard/build_kpis.py`"
    )
    st.stop()

om = data.get("objective_main")
kv = data.get("kpi_visibility")
kr = data.get("kpi_response_speed")
kc = data.get("kpi_visual_coverage")

if om:
    st.markdown(
        '<div class="overview-objective">'
        '<div class="overview-kicker">Objectif</div>'
        '<p>Réduire la surface brûlée par chaque feu en donnant aux commandants '
        'une vision complète de la situation, une réponse plus rapide et une stratégie adaptée.</p>'
        '</div>',
        unsafe_allow_html=True,
    )
    st.subheader("Indicateurs clés")
    overview_cards = []
    if kr:
        overview_cards.append(
            ("KPI 1A · Couverture", f"{kr['overlay']['pct_land_over_20min']:.2f}".replace(".", ",") + " %",
             "du territoire à plus de 20 min d'une caserne")
        )
    if kv:
        _es_top = kv.get("escalation")
        if _es_top:
            overview_cards.append(
                ("KPI 1B · Coordination", str(_es_top["n_ge100ha_within20"]),
                 "feux de plus de 100 ha malgré un trajet de moins de 20 min")
            )
        else:
            overview_cards.append(
                ("KPI 1B · Coordination", f"{kv['n_pillars_present']} / {kv['n_pillars_total']}",
                 "piliers de coordination centralisée présents")
            )
    if kc:
        overview_cards.append(
            ("KPI 2 · Détection", f"{kc['n_towers_real']} / {kc['n_cameras_real']}",
             "vigie / caméra dont la position réelle est connue")
        )
    cards_html = "".join(
        '<div class="overview-card">'
        f'<div class="overview-card-title">{html.escape(title)}</div>'
        f'<div class="overview-card-value">{html.escape(value)}</div>'
        f'<div class="overview-card-note">{html.escape(note)}</div>'
        '</div>'
        for title, value, note in overview_cards
    )
    st.markdown(f'<div class="overview-grid">{cards_html}</div>', unsafe_allow_html=True)
    st.caption("Le détail et la méthode de chaque indicateur figurent ci-dessous.")


# --- KPI 1 : couverture du territoire (partie A) puis coordination (partie B) --
if kv or kr:
    st.divider()
    st.header("KPI 1 — Coordination et couverture du territoire")

if kr:
    st.subheader(kr["label"])
    ov = kr["overlay"]
    r1, r2 = st.columns(2, gap="medium")
    with r1:
        with st.container(border=True):
            st.metric("Territoire à plus de 20 min d'une caserne", f"{ov['pct_land_over_20min']} %")
    with r2:
        with st.container(border=True):
            st.metric(
                "Feux réels situés dans cette zone", f"≈{ov['pct_real_fires_over_20min_center']} %",
                help=(
                    f"fourchette {ov['pct_real_fires_over_20min_range']} % sur "
                    f"{ov['n_filters_count_matched']} filtres dont le nombre de feux colle au chiffre réel"
                ),
            )

    cm = kr.get("coverage_map")
    if cm:
        st.markdown("#### Carte de couverture")
        grid_df = pd.DataFrame(cm["grid_points"])
        grid_df["color"] = grid_df["covered"].map(
            lambda c: [76, 140, 74, 170] if c else [192, 57, 43, 170]
        )
        caserne_df = pd.DataFrame(cm["casernes"])
        layer_grid = pdk.Layer(
            "ScatterplotLayer",
            data=grid_df,
            get_position=["lon", "lat"],
            get_fill_color="color",
            get_radius=850,
            radius_min_pixels=2,
            radius_max_pixels=14,
            pickable=False,
        )
        layer_casernes = pdk.Layer(
            "ScatterplotLayer",
            data=caserne_df,
            get_position=["lon", "lat"],
            get_fill_color=[20, 20, 20, 255],
            get_radius=350,
            radius_min_pixels=3,
            radius_max_pixels=8,
            stroked=True,
            get_line_color=[255, 255, 255, 255],
            line_width_min_pixels=1,
        )
        view_state = pdk.ViewState(latitude=41.86, longitude=8.97, zoom=8.3, pitch=0)
        st.pydeck_chart(
            pdk.Deck(
                layers=[layer_grid, layer_casernes],
                initial_view_state=view_state,
                map_provider=None,
                map_style=None,
            ),
            height=520,
        )
        st.caption("Vert = ≤20 min d'une caserne, rouge = plus loin. Points noirs = les casernes reelles.")

    st.divider()
    st.markdown("#### Comparaison avec les feux historiques")
    band_df = pd.DataFrame(kr["band_comparison"])
    grouped_bar_chart(
        band_df, "zone", "serie", "pct",
        {"Territoire": COLOR_NEUTRAL, "Feux reels": COLOR_BAD},
        title="",
    )

    with st.expander("▸ Détails, méthode et limites"):
        st.caption(
            f"Temps de trajet vers la caserne la plus proche, {kr['baseline_kpi_a']['n_stations']} "
            "casernes (reseau 2026), compare a l'emplacement reel des feux historiques."
        )
        if cm:
            st.caption(cm["note"])
        tt_df = pd.DataFrame(kr["travel_time_histogram"])
        tt_df["bucket"] = tt_df["bucket_min"].astype(str) + "-" + tt_df["bucket_max"].astype(str) + " min"
        tt_df = tt_df.set_index("bucket")[["pct_of_territory"]]
        tt_df.columns = ["% du territoire"]
        st.bar_chart(tt_df)
        st.info(ov["caveat"])

    st.divider()

if kv:
    st.subheader(kv["label"])

    es = kv.get("escalation")
    il = kv.get("ignition_location")
    if es:
        es_tiles = (
            f'<div class="kpi-tile good"><div class="kpi-value">{es["pct_within20"]}%</div>'
            f'<div class="kpi-label">Feux reels a moins de 20 min d\'une caserne (trajet reel)</div></div>'
            f'<div class="kpi-tile critical"><div class="kpi-value">{es["n_ge100ha_within20"]}</div>'
            f'<div class="kpi-label">... ont quand meme depasse 100 ha malgre ce trajet rapide</div></div>'
            f'<div class="kpi-tile critical"><div class="kpi-value">{es["worst_case"]["area_ha"]:.0f} ha</div>'
            f'<div class="kpi-label">Pire cas : {es["worst_case"]["commune"]} ({es["worst_case"]["date"]}), '
            f'{es["worst_case"]["travel_min"]} min de trajet seulement</div></div>'
        )
        st.markdown(f'<div class="kpi-row">{es_tiles}</div>', unsafe_allow_html=True)
        st.caption(f"Sur {es['n_total_fires']} feux reels — meme releve officiel que ci-dessous, meme reseau routier que la Partie A, aucune simulation.")

    with st.expander("▸ Détails, méthode et limites"):
        if es:
            st.caption(es["method"])
            st.error(es["verdict"])
            st.info(es["caveat"])
            worst_df = pd.DataFrame(es["worst_cases_table"])
            worst_df.columns = ["Date", "Commune", "Surface (ha)", "Trajet (min)"]
            st.dataframe(worst_df, hide_index=True, width="stretch")
            st.divider()

        if il:
            st.markdown(
                f"**Pour comparaison : la localisation officielle elle-meme est fragile** — le point de "
                f"depart declare tombe a l'interieur de la zone brulee finale pour seulement "
                f"{il['n_inside_pct']}% des {il['n_total_fires']} feux ou les deux releves officiels "
                "existent."
            )
            st.caption(il["method"])
            st.error(il["verdict"])
            st.info(il["caveat"])
            st.divider()

        st.caption(
            f"{kv['distinct_active_fire_days']} jours de feu actif (1990-2024, apres nettoyage commun) : "
            f"{kv['pct_days_2plus']}% ont 2+ feux en meme temps, {kv['pct_days_3plus']}% ont 3+, pic de "
            f"{kv['peak_day_fire_count']} le {kv['peak_day_date']}."
        )
        hist_df = pd.DataFrame(kv["histogram"]).set_index("n_fires")
        hist_df.columns = ["Nombre de jours"]
        st.bar_chart(hist_df)
        st.divider()

        st.markdown("**Preuve pour chaque pilier**")
        for p in kv["pillars"]:
            st.markdown(f"**{p['label']}**")
            st.caption(p["evidence"])
        st.divider()

        rh = kv.get("rejected_hypotheses")
        if rh:
            st.divider()
            st.markdown("**Hypotheses d'impact testees et rejetees (transparence)**")
            for h in rh:
                st.markdown(f"**{h['hypothese']}** — *{h['statut']}*")
                st.caption(h["raison"])

        ce = kv.get("concrete_example")
        if ce:
            st.divider()
            st.markdown("**Exemple concret : deux feux, deux tactiques opposees, une seule reponse**")
            ca, cb = st.columns(2)
            with ca:
                sa = ce["scenario_a"]
                st.markdown(f"**{sa['titre']}**")
                st.markdown(f"- Doctrine ({sa['doctrine_rule']} — *{sa['doctrine_titre']}*) : {sa['doctrine_action']}")
                st.markdown(f"- Simulation : {sa['sim_action']}")
            with cb:
                sb = ce["scenario_b"]
                st.markdown(f"**{sb['titre']}**")
                st.markdown(f"- Doctrine ({sb['doctrine_rule']} — *{sb['doctrine_titre']}*) : {sb['doctrine_action']}")
                st.markdown(f"- Simulation : {sb['sim_action']}")
            st.warning(ce["takeaway"])

        st.divider()
        st.error(kv["verdict"])
        st.info(kv["caveat"])

if kv:
    pillar_icons_html = ""
    for p in kv["pillars"]:
        cls = "good" if p["present"] else "critical"
        icon = "Oui" if p["present"] else "Non"
        pillar_icons_html += (
            f'<div class="kpi-tile {cls}"><div class="kpi-value">{icon}</div>'
            f'<div class="kpi-label">{p["label"]}</div></div>'
        )
    st.markdown(f'<div class="kpi-row">{pillar_icons_html}</div>', unsafe_allow_html=True)
    st.caption(f"{kv['n_pillars_present']}/{kv['n_pillars_total']} piliers d'une coordination centralisee existent aujourd'hui.")

if kv or kr:
    st.divider()

# --- KPI 2 : couverture visuelle du territoire (detection) ---------------------
if kc:
    st.header(kc["label"])
    st.markdown(
        "**Objectif : disposer d'images du feu en direct pour intervenir plus vite, "
        "localiser son départ avec plus de précision et ainsi limiter les feux mal reportés.**"
    )

    st.markdown(
        f"""
        <div class="kpi-row">
          <div class="kpi-tile critical">
            <div class="kpi-value">{kc['n_towers_real']}</div>
            <div class="kpi-label">Position réelle de vigie connue (sur tout le réseau SDIS 2A)</div>
          </div>
          <div class="kpi-tile critical">
            <div class="kpi-value">{kc['n_cameras_real']}</div>
            <div class="kpi-label">Position réelle de caméra connue</div>
          </div>
          <div class="kpi-tile warning">
            <div class="kpi-value">{kc['n_methods_known']}/{kc['n_methods_total']}</div>
            <div class="kpi-label">Moyens de détection avec portée et délai connus</div>
          </div>
        </div>
        """,
        unsafe_allow_html=True,
    )

    cm = kc.get("map")
    if cm:
        st.markdown("#### Carte de détection")
        ZONE_COLOR = {
            "bon_et_mauvais_temps": [36, 143, 82, 190],
            "bon_temps_seulement": [177, 75, 48, 175],
            "hors_portee": [177, 75, 48, 175],
        }
        grid_df = pd.DataFrame(cm["grid_points"])
        grid_df["color"] = grid_df["zone"].map(ZONE_COLOR)
        tower_df = pd.DataFrame([cm["tower"]])
        caserne_df = pd.DataFrame(cm.get("casernes") or [])
        layer_grid = pdk.Layer(
            "ScatterplotLayer", data=grid_df, get_position=["lon", "lat"],
            get_fill_color="color", get_radius=850, radius_min_pixels=2, radius_max_pixels=14,
            pickable=False,
        )
        layers = [layer_grid]
        layer_tower_range = pdk.Layer(
            "ScatterplotLayer", data=tower_df, get_position=["lon", "lat"],
            get_fill_color=[0, 0, 0, 0], get_radius=kc["vigie_range_km_bad"] * 1000,
            stroked=True, get_line_color=[20, 25, 28, 230], line_width_min_pixels=2,
            pickable=False,
        )
        layers.append(layer_tower_range)
        if not caserne_df.empty:
            caserne_range_m = kc.get("caserne_illustrative_range_km", 0) * 1000
            layer_caserne_range = pdk.Layer(
                "ScatterplotLayer", data=caserne_df, get_position=["lon", "lat"],
                get_fill_color=[39, 165, 83, 205], get_radius=caserne_range_m,
                radius_min_pixels=4, radius_max_pixels=40, stroked=False, pickable=False,
            )
            layer_casernes = pdk.Layer(
                "ScatterplotLayer", data=caserne_df, get_position=["lon", "lat"],
                get_fill_color=[213, 91, 48, 255], get_radius=350, radius_min_pixels=3, radius_max_pixels=8,
                stroked=True, get_line_color=[20, 90, 50, 255], line_width_min_pixels=2,
            )
            layers.append(layer_caserne_range)
            layers.append(layer_casernes)
        layer_tower = pdk.Layer(
            "ScatterplotLayer", data=tower_df, get_position=["lon", "lat"],
            get_fill_color=[213, 91, 48, 255], get_radius=1200, radius_min_pixels=6, radius_max_pixels=16,
            stroked=True, get_line_color=[20, 25, 28, 255], line_width_min_pixels=2,
        )
        layers.append(layer_tower)
        view_state = pdk.ViewState(latitude=41.86, longitude=8.97, zoom=8.3, pitch=0)
        st.pydeck_chart(
            pdk.Deck(layers=layers, initial_view_state=view_state, map_provider=None, map_style=None),
            height=480,
        )
        st.caption(
            "Vert foncé et cercle noir = portée théorique de la vigie par mauvaises conditions (13,4 km). "
            "Cercles verts = champ visuel illustratif de 3 km autour des casernes, non mesuré. "
            "Terre cuite = reste du territoire ; la portée supplémentaire par beau temps n'est pas affichée."
        )

    loc = (kv or {}).get("ignition_location")
    if loc:
        n_wrong = loc["n_outside"] - loc["n_on_edge"] + loc["n_no_match"]
        pct_wrong = f"{100 * n_wrong / loc['n_total_fires']:.1f}".replace(".", ",")
        st.markdown(
            '<div class="kpi-row"><div class="kpi-tile critical">'
            f'<div class="kpi-value">{n_wrong}</div>'
            f'<div class="kpi-label">Feux mal reportés sur {loc["n_total_fires"]} ({pct_wrong} %) : point de départ '
            'enregistré hors de la zone brûlée (1990-2024)</div>'
            '</div></div>',
            unsafe_allow_html=True,
        )

    det_df = pd.DataFrame(kc["detection_methods"])[["nom", "portee_km", "delai_detection_min"]]
    det_df.columns = ["Moyen", "Portee (km)", "Delai de detection (min)"]
    det_df = det_df.fillna("—")
    st.dataframe(det_df, hide_index=True, width="stretch")

    with st.expander("▸ Détails, méthode et limites"):
        if cm:
            st.warning(kc["terrain_caveat"])
        st.info(kc["caserne_range_caveat"])
        st.caption(kc["camera_trial_note"])
        st.warning(kc["verdict"])
