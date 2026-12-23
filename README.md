# The Book of Gates

A web page drawn by a computer made of 2,640 NAND gates and 145 flip-flops, simulated in your browser.
Type something and it typesets your words. Break a gate and see what it writes instead. Tap any pixel to ask why it is there.

Work in progress. It will live at [duat.dev](https://duat.dev).

- `src/hdl` the computer, gate by gate
- `firmware` the program that draws the page
- `src/sim` turns the gates into WebAssembly
- `test` checks the gates against a separately written model (`npm test`)
