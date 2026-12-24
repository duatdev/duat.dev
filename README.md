# The Book of Gates

Twelve gates, each with a guardian, on a page of stone. The page is drawn by a small computer made of 2,637 NAND gates and
145 flip-flops, worked out tick by tick in your browser. Eleven of the guardians ask for something a working machine cannot do, and the twelfth
wants forty thousand knocks. To get through, break the machine in the right place.

It runs at https://duatdev.github.io/duat.dev/ and will live at [duat.dev](https://duat.dev).

## How it works

- `src/hdl` builds the computer gate by gate: 16 bits wide, two ticks an instruction.
- `firmware/gates.asm` is the one program it runs, in a loop: it sets the type, draws the door and runs the guardian's check.
- `src/sim/live.js` turns the gates into WebAssembly. A broken gate is a wire stuck at 0 or 1, and the code is made anew for each break.
  `src/sim/codegen.js` and `record.js` run up to 128 machines side by side and write down what every wire did.
- `src/trace` answers "why?". It compares the broken run with a repaired one and follows the first difference back to the gate.
- `src/game` holds the gates, the clock that can stop and turn back, and the links that replay what somebody did.
- `src/stone` draws the page in stone with WebGL2 and no libraries. Without WebGL2 the page is flat and works the same.

Not made of gates: the memory, the screen, the clock, the input wires, turning back time, and the stone.

## Running it

No build step and nothing to install for the site itself.

    node tools/serve.mjs     # http://127.0.0.1:4173
    npm test                 # about a minute

The tests hold the gates against a separately written model of the computer, check that each guardian stays shut for a working
machine and opens for its own solution, and check the answers to "why?" against recordings.

## Sources

The guardians and what they say are invented. What the site says about the ancient book comes from John and Colleen Darnell,
*The Ancient Egyptian Netherworld Books* (2018), Giovanni Belzoni's *Narrative* (1820) and the Theban Mapping Project.
The typeface on the stone was drawn for this project. The ledge is set in Alegreya, under the Open Font License.
