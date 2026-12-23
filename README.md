# Plate and Shell

A 2D sandbox for firing shells at armor plate, for desktop and phone browsers.

Live at https://cmdr-duckworthy.github.io/plate-and-shell/

- Metal bends, cracks, melts and cools. Explosives burn from the fuze and turn into gas.
- Draw your own shells and targets, or import `*.armorsandbox.json` files.
- Designs stay in your browser.

## Run it

There is no build step. Serve the folder and open it:

    python3 -m http.server

`node test.js` runs the self-check. Add the path of a design file to simulate that too. After changing a script or the stylesheet, run `node test.js --stamp` so browsers fetch the new files instead of cached ones.

## Files

- `materials.js`: material numbers and the design file format
- `sim.js`: the physics (MLS-MPM), in a Web Worker
- `designs.js`: built-in shells and targets
- `main.js`: interface, builder and WebGL2 drawing

The physics is simplified for speed: elastic stiffness and explosive energy are scaled down, and heating is scaled up. It is not an engineering tool. 
