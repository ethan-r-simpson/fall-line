# Fall Line

A browser tool that turns a ski resort into a multicolour 3D print for Bambu AMS printers. Runs are raised on the terrain in their trail rating colour, lifts are dashed lines, and a strip along the front carries the resort name and a legend. The output is a single 3MF with one part per colour.

Live: https://ethan-r-simpson.github.io/slsjsfd-qi6/

Not yet test-printed.

## Using it
Search for a ski area, pick it and build. Advanced settings cover viewing side, width, framing, height boost, terrain smoothing, a flat or 40° title strip, the legend and the map edges. "Fix runs on a map" lets you rate runs that have no rating and draw runs that OpenStreetMap is missing. Edits are kept in your browser.

## Data
- Runs and lifts: OpenStreetMap (`piste:type=downhill`, `piste:difficulty`, `aerialway`) through Overpass, or the OSM API when Overpass is unavailable.
- Ski area list: OpenSkiMap, reduced to name, region and bounds in `ski_areas.json` (rebuild with `pipeline/build_ski_area_index.py`).
- Elevation: Terrarium tiles. For areas up to 15 km across, NRCan HRDEM lidar in Canada and USGS 3DEP in the US where available.

## Code
- `core.js` heightmap, smoothing, meshes and 3MF writer
- `elev.js` lidar sources
- `index.html` interface, search, preview and run editor
- `pipeline/` Python version used for Blender renders
- `test/` Node checks that every part is a closed mesh

## Credits
Map data © OpenStreetMap contributors, ODbL. Prints made from it should credit "© OpenStreetMap contributors". Ski area list from OpenSkiMap. Lidar from Natural Resources Canada (Open Government Licence, Canada) and the USGS 3D Elevation Program.
