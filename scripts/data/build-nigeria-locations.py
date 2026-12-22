"""
Builds scripts/data/nigeria-locations.json.gz, the data loaded by `pnpm seed:locations`.

Sources (download both into one folder and pass it as the first argument):
  1. INEC polling units, scraped from IReV: 37 states, 774 LGAs, 8,809 wards, 176,846 polling units,
     each with its official INEC code. This is the authority for the hierarchy, the codes and the names.
     https://github.com/Emeka-Onwuepe/Polling_Units_in_Nigeria  -> Nigeria_polling_units.csv
  2. Ward names and centre coordinates (MIT licence), used only where a LGA/ward name matches INEC's
     exactly (ignoring case and punctuation): it supplies the properly cased name and the ward's coordinate.
     Everything else keeps INEC's name, re-cased, and has no coordinate.
     https://github.com/temikeezy/nigeria-geojson-data  -> data/full.json

Polling units become communities: INEC publishes no community list, and polling units are the most
detailed official list of named places inside each ward. Each one takes its ward's centre coordinate,
which is close enough for the 25 km GPS check in LocationsService.verifyLocation.

    python scripts/data/build-nigeria-locations.py <folder-with-sources>
"""
import csv
import difflib
import gzip
import json
import os
import re
import sys
from collections import OrderedDict

SRC = sys.argv[1]
OUT = os.path.join(os.path.dirname(os.path.abspath(__file__)), 'nigeria-locations.json.gz')

# INEC state name -> (display name, ISO 3166-2:NG code)
STATES = {
    'abia': ('Abia', 'AB'), 'adamawa': ('Adamawa', 'AD'), 'akwa ibom': ('Akwa Ibom', 'AK'),
    'anambra': ('Anambra', 'AN'), 'bauchi': ('Bauchi', 'BA'), 'bayelsa': ('Bayelsa', 'BY'),
    'benue': ('Benue', 'BE'), 'borno': ('Borno', 'BO'), 'cross river': ('Cross River', 'CR'),
    'delta': ('Delta', 'DE'), 'ebonyi': ('Ebonyi', 'EB'), 'edo': ('Edo', 'ED'), 'ekiti': ('Ekiti', 'EK'),
    'enugu': ('Enugu', 'EN'), 'fct': ('Federal Capital Territory', 'FC'), 'gombe': ('Gombe', 'GO'),
    'imo': ('Imo', 'IM'), 'jigawa': ('Jigawa', 'JI'), 'kaduna': ('Kaduna', 'KD'), 'kano': ('Kano', 'KN'),
    'katsina': ('Katsina', 'KT'), 'kebbi': ('Kebbi', 'KE'), 'kogi': ('Kogi', 'KO'), 'kwara': ('Kwara', 'KW'),
    'lagos': ('Lagos', 'LA'), 'nasarawa': ('Nasarawa', 'NA'), 'niger': ('Niger', 'NI'), 'ogun': ('Ogun', 'OG'),
    'ondo': ('Ondo', 'ON'), 'osun': ('Osun', 'OS'), 'oyo': ('Oyo', 'OY'), 'plateau': ('Plateau', 'PL'),
    'rivers': ('Rivers', 'RI'), 'sokoto': ('Sokoto', 'SO'), 'taraba': ('Taraba', 'TA'), 'yobe': ('Yobe', 'YO'),
    'zamfara': ('Zamfara', 'ZA'),
}
GEO_STATE_ALIASES = {'Nassarawa': 'Nasarawa'}

# INEC LGA names that are misspelled or abbreviated in the polling-unit data -> official spelling.
LGA_FIXES = {
    'gire 1': 'Girei', 'ihala': 'Ihiala', 'maiduguri m. c.': 'Maiduguri', 'aniochasouth': 'Aniocha South',
    'ika north- east': 'Ika North East', 'uhunmwode': 'Uhunmwonde', 'yalmaltu/ deba': 'Yamaltu/Deba',
    'danbata': 'Dambatta', 'dawaki kudu': 'Dawakin Kudu', 'dawaki tofa': 'Dawakin Tofa',
    'garun malam': 'Garun Mallam', 'malufashi': 'Malumfashi', 'kogi . k. k.': 'Kogi', 'mopa moro': 'Mopa-Muro',
    'ogori mangogo': 'Ogori/Magongo', 'barikin ladi': 'Barkin Ladi', 'abua-odual': 'Abua/Odual',
    'akuku toru': 'Akuku-Toru', 'opobo/nekoro': 'Opobo/Nkoro', 's/birni': 'Sabon Birni', 'karasawa': 'Karasuwa',
    'edatti': 'Edati', 'birniwa': 'Biriniwa', 'municipal': 'Abuja Municipal', 'abuja municipal': 'Abuja Municipal',
}

ROMAN = re.compile(r'^(?=[ivx]+$)x{0,2}(ix|iv|v?i{0,3})$', re.I)
SMALL = {'of', 'and', 'by', 'the', 'in', 'at', 'on', 'to', 'opp', 'opp.', 'near', 'beside', 'behind'}
ABBREV = {'lga', 'lgea', 'lea', 'ume', 'ucc', 'pry', 'jss', 'sss', 'cms', 'rcm', 'ecwa', 'nysc', 'gra', 'phc', 'lg', 'ug'}


def norm(s):
    return re.sub(r'[^a-z0-9]', '', s.lower().replace('&', 'and'))


def tidy(s):
    """INEC names are lower case with stray spacing; give them readable casing."""
    s = re.sub(r'\s+', ' ', s).strip(' ,.-')
    s = re.sub(r'\s*,\s*', ', ', s)
    words = []
    for i, word in enumerate(s.split(' ')):
        def fix(part):
            if not part:
                return part
            if ROMAN.match(part) and i > 0:
                return part.upper()
            if part.lower() in ABBREV:
                return part.upper()
            # Capitalise each piece split by / - ( so "k/g" -> "K/G", "oke-amu" -> "Oke-Amu".
            return re.sub(r"(^|[/\-(\"])([a-z])", lambda m: m.group(1) + m.group(2).upper(), part)
        if i > 0 and word.lower() in SMALL:
            words.append(word.lower())
        else:
            words.append(fix(word))
    return ' '.join(words)


def geo_name(name):
    """The geodata has stray double spaces and a few lower-case starts ("ikire 'A'")."""
    name = re.sub(r'\s+', ' ', name).strip()
    return name[:1].upper() + name[1:]


def roman_digits(name):
    """INEC writes Roman numerals with digits ("Ajase Ipo 11", "Asang 1v"); turn them back into II, IV."""
    words = name.split()
    if len(words) > 1 and words[-2].lower() != 'ward' and re.fullmatch(r'[1vx]*1[1vx]*', words[-1].lower()):
        words[-1] = words[-1].lower().replace('1', 'i').upper()
    return ' '.join(words)


def best_match(name, candidates):
    """Exact match after normalising. Near matches were checked and were often a different place
    (Ethiope East vs Ethiope West, Ajase Ipo II vs Ajase Ipo I), so they are not used."""
    key = norm(roman_digits(name))
    for c in candidates:
        if norm(c['name']) == key:
            return c
    return None


def ward_pool(inec_lga, geo_lgas, exact):
    """LGA whose wards are searched. Without an exact LGA match, the closest-spelled LGA is used, but only
    exact ward names are taken from it, so a wrong guess (Ethiope West for East) contributes nothing."""
    if exact:
        return exact
    keys = {norm(g['name']): g for g in geo_lgas}
    close = difflib.get_close_matches(norm(inec_lga), list(keys), n=1, cutoff=0.6)
    return keys[close[0]] if close else None


def main():
    geo = {GEO_STATE_ALIASES.get(s['state'], s['state']): s for s in json.load(open(os.path.join(SRC, 'full.json'), encoding='utf8'))}

    tree = OrderedDict()
    with open(os.path.join(SRC, 'Nigeria_polling_units.csv'), encoding='utf8', errors='replace') as f:
        for r in csv.DictReader(f):
            sc, lc, wc = r['state_code'], r['lg_code'], r['ward_code']
            st = tree.setdefault(sc, {'inec': r['state'], 'lgas': OrderedDict()})
            lg = st['lgas'].setdefault(lc, {'inec': r['lg'], 'wards': OrderedDict()})
            wd = lg['wards'].setdefault(wc, {'inec': r['ward'], 'units': []})
            wd['units'].append((r['location'], r['code']))

    stats = {'lga_named': 0, 'ward_named': 0, 'wards': 0, 'units': 0}
    out = []
    for sc, st in sorted(tree.items(), key=lambda kv: int(kv[0])):
        name, iso = STATES[st['inec'].strip().lower()]
        geo_lgas = geo[name]['lgas']
        lgas = []
        for lc, lg in sorted(st['lgas'].items(), key=lambda kv: int(kv[0])):
            fixed = LGA_FIXES.get(re.sub(r'\s+', ' ', lg['inec']).strip().lower())
            g_lga = best_match(fixed or lg['inec'], geo_lgas)
            stats['lga_named'] += bool(g_lga)
            pool = ward_pool(fixed or lg['inec'], geo_lgas, g_lga)
            wards = []
            ordered = sorted(lg['wards'].items(), key=lambda kv: int(kv[0]))
            # INEC dropped the numeral from some wards ("odi" three times for Odi I, II, III): number them in code order.
            seen, counts = {}, {}
            for _, wd in ordered:
                counts[wd['inec']] = counts.get(wd['inec'], 0) + 1
            for _, wd in ordered:
                if counts[wd['inec']] > 1:
                    seen[wd['inec']] = seen.get(wd['inec'], 0) + 1
                    wd['inec'] = f"{wd['inec']} {'I' * seen[wd['inec']] if seen[wd['inec']] < 4 else ['IV', 'V', 'VI'][seen[wd['inec']] - 4]}"
            for wc, wd in ordered:
                g_ward = best_match(wd['inec'], pool['wards']) if pool else None
                stats['ward_named'] += bool(g_ward)
                stats['wards'] += 1
                units = sorted({(tidy(loc), code) for loc, code in wd['units']}, key=lambda u: u[1])
                stats['units'] += len(units)
                wards.append({
                    'n': geo_name(g_ward['name']) if g_ward else tidy(roman_digits(wd['inec'])),
                    'c': f'{sc}/{lc}/{wc}',
                    'lat': round(g_ward['latitude'], 6) if g_ward and g_ward.get('latitude') is not None else None,
                    'lng': round(g_ward['longitude'], 6) if g_ward and g_ward.get('longitude') is not None else None,
                    'u': [[n, c] for n, c in units],
                })
            lgas.append({'n': fixed or (geo_name(g_lga['name']) if g_lga else tidy(lg['inec'])), 'c': f'{sc}/{lc}', 'w': wards})
        out.append({'n': name, 'c': iso, 'l': lgas})

    with gzip.open(OUT, 'wt', encoding='utf8') as f:
        json.dump(out, f, ensure_ascii=False, separators=(',', ':'))
    lga_total = sum(len(s['l']) for s in out)
    print(f"states {len(out)}, lgas {lga_total}, wards {stats['wards']}, polling units {stats['units']}")
    print(f"tidy names/coordinates matched: LGAs {stats['lga_named']}/{lga_total}, wards {stats['ward_named']}/{stats['wards']}")
    print(f'wrote {OUT} ({os.path.getsize(OUT) / 1e6:.1f} MB)')


if __name__ == '__main__':
    main()
