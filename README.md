# Fall Line

Turn any ski resort into a multicolour 3D print. Runs are raised on the snow in green, blue and black
by difficulty, lifts are dashed black lines, and a front strip carries the resort name and a legend.
The download is one 3MF with four parts for AMS slots 1 to 4 (white, green, blue, black).

**Status: early demo.** Not yet tested on a printer or in Bambu Studio.

## Use it
Open the page, search for a resort (or pick a preset), set width, viewing side and height boost,
then **Build model** and **Download 3MF**. Everything runs in your browser.

## How it works
- Runs and lifts: OpenStreetMap (`piste:type=downhill`, `piste:difficulty`, `aerialway`) via the Overpass API.
- Terrain: Terrarium elevation tiles (Mapzen, AWS Open Data).
- `core.js` builds the terrain block, drapes each run as a closed ribbon on the surface and writes the 3MF.
- `pipeline/` is a Python version used for renders (Blender) and boolean-cut print files.

## Credits
Map data © OpenStreetMap contributors, available under the Open Database Licence (ODbL).
Prints made from this data must credit "© OpenStreetMap contributors".
