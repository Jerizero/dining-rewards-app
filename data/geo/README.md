# NYC neighborhood polygons

`nta2020.json` holds the 262 NYC Department of City Planning **2020 Neighborhood Tabulation Areas** (NYC Open Data `9nt8-h7nd`, pulled Dec 17 2026), used by `scripts/classifier.cjs` to put each venue in a neighborhood chip. The generator reads it; the browser bundle never does.

- Fields: `code` (NTA2020), `name` (NTAName), `boro` (BoroName), `type` (NTAType: 0 residential, 5 rural, 6 special, 7 cemetery, 8 airport, 9 park), `bbox` `[minLon, minLat, maxLon, maxLat]`, `polys` (GeoJSON MultiPolygon rings, lon/lat).
- Simplified server-side with `simplify_preserve_topology(the_geom, 0.0001)` (about 10 m) and rounded to 5 decimals to keep the file under 400 KB.
- NTAs nest inside boroughs and exclude open water, so the borough check uses each NTA's `boro` field rather than a separate Borough Boundaries file.
- To refresh: query `9nt8-h7nd` for `nta2020, ntaname, boroname, ntatype, simplify_preserve_topology(the_geom, 0.0001)` (all 262 rows), rebuild this file with the same shape, then run `npm test` (the tests fail if a Manhattan, Brooklyn or Queens code has no chip).
