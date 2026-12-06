"""Distance chart for statewide.json: non-renewal rate by how close a ZIP's center was to the nearest
fire from an EARLIER year (2015 up to the year before). Pooled: sum(non-renewed) / sum(up for renewal).
Rows 2016-2023 (2015 has no earlier fire in the data)."""
import sys, json, pandas as pd
stats, dist, sw = sys.argv[1:4]
d = pd.read_csv(stats, dtype={'zip': str}); D = json.load(open(dist))
d = d[(d.year >= 2016) & d.expiring.notna()]
def nearest(z, y):
    ks = [km for fy, km in D.get(z, []) if fy < y]
    return min(ks) if ks else None
d['km'] = [nearest(z, y) for z, y in zip(d.zip, d.year)]
def bucket(k):
    if k is None or pd.isna(k): return 'Over 30 km'
    return 'Inside a burn area' if k == 0 else 'Under 5 km' if k < 5 else '5–15 km' if k < 15 else '15–30 km'
d['bucket'] = [bucket(k) for k in d.km]
order = ['Inside a burn area', 'Under 5 km', '5–15 km', '15–30 km', 'Over 30 km']
g = d.groupby('bucket').agg(nr=('nr', 'sum'), exp=('expiring', 'sum'), n=('zip', 'size')).reindex(order)
g['rate'] = (100 * g.nr / g.exp).round(1)
print(g)
s = json.load(open(sw))
s['distance'] = [{'bucket': b, 'rate': float(g.loc[b, 'rate']), 'zipYears': int(g.loc[b, 'n'])} for b in order]
json.dump(s, open(sw, 'w'), indent=2, ensure_ascii=False)
