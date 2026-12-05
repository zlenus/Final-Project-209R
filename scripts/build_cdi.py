"""Merge CDI ZIP files into data/zip_stats.csv (real values; no placeholders).
rate = total non-renewed / (renewed + non-renewed), i.e. share of expiring policies not renewed.
2015-2019 from the 2015-2021 file; 2020-2023 from the 2020-2023 file (most recent release).
ZIPs with < 50 expiring policies in a year are left blank (too noisy)."""
import sys, pandas as pd
old, new, zipcounty, out = sys.argv[1:5]
a = pd.read_excel(old); a.columns = ['county','zip','year','new','renewed','nr_insured','nr_insurer']
b = pd.read_excel(new); b.columns = ['county','zip','year','new','renewed','nr']
a['nr'] = a.nr_insured + a.nr_insurer
d = pd.concat([a[a.year <= 2019][['zip','year','new','renewed','nr','nr_insurer']], b[['zip','year','new','renewed','nr']]])
d['zip'] = d.zip.astype(str).str.zfill(5)
d['expiring'] = d.renewed + d.nr
d['nonrenewal_rate'] = (100 * d.nr / d.expiring).round(1).where(d.expiring >= 50)
d['insurer_rate'] = (100 * d.nr_insurer / d.expiring).round(1).where(d.expiring >= 50)
c = pd.read_csv(zipcounty, dtype={'ZCTA5CE10': str}).rename(columns={'ZCTA5CE10': 'zip', 'name': 'county'})[['zip','county']]
d = d.merge(c, on='zip', how='inner')     # keep ZIPs that exist on the map
d['avg_premium'] = None; d['source'] = 'cdi'
d = d.sort_values(['zip','year'])
d[['zip','county','year','avg_premium','nonrenewal_rate','insurer_rate','expiring','new','nr','source']].to_csv(out, index=False)
print(len(d), 'rows', d.zip.nunique(), 'zips; blank rates:', d.nonrenewal_rate.isna().sum())
s = d.groupby('year')[['new','nr','expiring']].sum(); s['rate'] = (100*s.nr/s.expiring).round(1); print(s)
