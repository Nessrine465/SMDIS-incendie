"""Construit la dimension commune historisée (SCD type 2) de la Corse-du-Sud (2A) à partir du COG INSEE.

Usage :
  python3 pipeline/territory/build_dim_territory.py [<cog_dir> <out_dir>]
  Par défaut : <FIRE_FORCE_DATA>/raw/territory/s10-insee-cog-2026 (voir sim/firesim/paths.py) et data/staging/territory.

Entrées (dans <cog_dir>) : v_commune_depuis_1943.csv, v_mvt_commune_2026.csv (COG INSEE, millésime 2026)
Sorties (dans <out_dir>) : dim_territory.csv, crosswalk.csv, events.csv
Idempotent : sortie triée, fins de ligne LF, sans horodatage. Deux exécutions donnent des fichiers identiques.

Conventions
- commune_code : texte de 5 caractères, jamais converti en entier ('2A004' et '20004' sont deux codes).
- Dates au format AAAAMMJJ. valid_from = premier jour valide. valid_to = dernier jour valide (inclus) ; 99991231 = toujours valide.
  DATE_FIN de l'INSEE est exclusive (égale au DATE_DEBUT suivant), donc valid_to = DATE_FIN - 1 jour.
- Périmètre : communes de 2A en 2026, plus leurs anciens codes 20xxx (Corse avant la scission 2A/2B
  du 1976-01-01, événement MOD=41), pour relier les feux de 1973-1975. Les communes de 2B sont hors périmètre.
- department_code : code valable sur la période ('20' avant le 1976-01-01, '2A' après).
- current_code relie toutes les versions d'une même commune, malgré les changements de code (clé ancien -> actuel).
"""
import csv, os, sys, datetime

ROOT = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "..")
sys.path.insert(0, os.path.join(ROOT, "sim"))
from firesim.paths import RAW  # noqa: E402

DEFAULT_COG = str(RAW / "territory" / "s10-insee-cog-2026")
DEFAULT_OUT = os.path.join(ROOT, "data", "staging", "territory")

FAR = "99991231"


def ymd(iso):
    return iso.replace("-", "")


def day_before(iso):
    d = datetime.date.fromisoformat(iso) - datetime.timedelta(days=1)
    return d.strftime("%Y%m%d")


def read_csv(path):
    with open(path, encoding="utf-8", newline="") as f:
        return list(csv.DictReader(f))


def write_csv(path, header, rows):
    tmp = path + ".tmp"
    with open(tmp, "w", encoding="utf-8", newline="") as f:
        w = csv.writer(f, lineterminator="\n")
        w.writerow(header)
        w.writerows(rows)
    os.replace(tmp, path)  # atomique : pas de fichier à moitié écrit en cas d'arrêt


def main(cog_dir, out_dir):
    hist = read_csv(os.path.join(cog_dir, "v_commune_depuis_1943.csv"))
    mvt = read_csv(os.path.join(cog_dir, "v_mvt_commune_2026.csv"))

    # 1. communes 2A actuelles = lignes encore valides (DATE_FIN vide), type COM
    current = {r["COM"] for r in hist if r["COM"].startswith("2A") and r["DATE_FIN"] == "" and r["TYPECOM"] == "COM"}

    # 2. successeurs, d'après les événements où un code disparaît ou change :
    #    MOD 41 = changement de département (20xxx -> 2Axxx, 1976-01-01) ; MOD 31 = fusion (code absorbé -> code absorbant).
    #    Les chaînes sont suivies (ex. 20237 -> 20308 (fusion 1965) -> 2A308 (changement de code 1976)).
    succ = {}
    for e in sorted(mvt, key=lambda x: x["DATE_EFF"]):
        if e["TYPECOM_AV"] == "COM" and e["COM_AV"] != e["COM_AP"] and e["MOD"] in ("31", "41"):
            succ.setdefault(e["COM_AV"], (e["COM_AP"], e["DATE_EFF"], e["MOD"], e["LIBELLE_AV"]))
    old_to_cur, xw_rows = {}, []
    for old, (nxt, d0, mod0, lib0) in sorted(succ.items()):
        hops, cur, seen = 1, nxt, {old, nxt}
        # garde-fou : certains codes font des allers-retours (ex. 78143 <-> 91143 en 1968-69), sinon boucle infinie
        while cur in succ and cur not in current and succ[cur][0] not in seen:
            cur = succ[cur][0]
            seen.add(cur)
            hops += 1
        if cur in current:
            old_to_cur[old] = cur
            label = {"41": "changement de departement (Corse 20 -> 2A)", "31": "fusion (commune absorbee)"}[mod0]
            xw_rows.append((old, cur, ymd(d0), mod0, label, lib0, "", hops))
    cur_name = {r["COM"]: r["LIBELLE"] for r in hist if r["COM"] in current and r["DATE_FIN"] == ""}
    xw_rows = [(o, c, d, m, l, n, cur_name[c], h) for (o, c, d, m, l, n, _, h) in xw_rows]
    xw_rows.sort()
    # les codes 2A actuels pointent sur eux-mêmes : géré par les lecteurs, non répété ici

    # 3. versions
    def current_code_of(code):
        return code if code in current else old_to_cur.get(code)

    dim = []
    for r in hist:
        code = r["COM"]
        cc = current_code_of(code)
        if cc is None or r["TYPECOM"] != "COM":
            continue
        vfrom = ymd(r["DATE_DEBUT"])
        vto = day_before(r["DATE_FIN"]) if r["DATE_FIN"] else FAR
        dep = code[:2]  # '20' or '2A'
        dim.append([code, r["LIBELLE"], r["NCC"], dep, vfrom, vto, "1" if vto == FAR else "0", cc])
    dim.sort(key=lambda x: (x[7], x[4], x[0]))
    rows = [[i + 1] + d for i, d in enumerate(dim)]
    os.makedirs(out_dir, exist_ok=True)
    write_csv(os.path.join(out_dir, "dim_territory.csv"),
              ["territory_key", "commune_code", "commune_name", "name_ncc", "department_code",
               "valid_from", "valid_to", "is_current", "current_code"], rows)
    write_csv(os.path.join(out_dir, "crosswalk.csv"),
              ["old_code", "current_code", "first_change_date", "first_event_mod", "first_event_label", "old_name", "current_name", "hops"], xw_rows)

    # 4. tous les événements touchant ces communes (avant ou après 1976) : renommages, etc.
    scope = set(old_to_cur) | current
    ev = [(ymd(e["DATE_EFF"]), e["MOD"], e["COM_AV"], e["LIBELLE_AV"], e["COM_AP"], e["LIBELLE_AP"])
          for e in mvt if e["COM_AV"] in scope or e["COM_AP"] in scope]
    ev.sort()
    write_csv(os.path.join(out_dir, "events.csv"),
              ["event_date", "event_mod", "code_before", "name_before", "code_after", "name_after"], ev)
    print(f"dim_territory : {len(rows)} versions, {len({d[7] for d in dim})} communes ; "
          f"crosswalk : {len(xw_rows)} anciens codes ; événements : {len(ev)}")


if __name__ == "__main__":
    if len(sys.argv) == 1:
        main(DEFAULT_COG, DEFAULT_OUT)
    elif len(sys.argv) == 3:
        main(sys.argv[1], sys.argv[2])
    else:
        sys.exit(__doc__)
