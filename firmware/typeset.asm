; The program that draws the page. It runs on the gates in src/hdl/cpu.js.
; Memory:  0x0000 this program   0x1000 the font   0x2000 the text   0x4000 the page   0x7fff notes to self
; Font:    16 words per character. Word 0 is how far the pen moves. Words 1-15 are rows of ink, left bit first.
;
; After ";" the text before "::" says what the line does, and the text after it names the value.
; The site quotes these when it explains a pixel, so they have to stay true.

; #Setup
        jmp  start              ; skip over the settings
wide:   word 0                  ; how many pixels wide the page is
words:  word 0                  ; how many 16-pixel words wide the page is
start:  lui  r1, TEXT           ; start at the first character of the text :: the place in the text
        lui  r6, PAGE           ; start on the first line of the page :: the line being written
        li   r2, 0              ; put the pen at the left edge :: the pen's distance from the left edge

; #Measuring the next word
word:   mov  r4, r1             ; look ahead from the current character :: the place being looked at
        mov  r5, r2             ; measure from where the pen is :: where the word would end
look:   lw   r3, [r4]           ; look at a character of the next word :: the character
        addi r4, r4, 1          ; look one character further :: the place being looked at
        li   r7, 32             ; 32 is the code for a space :: the code for a space
        slt  r7, r7, r3         ; is this a letter, or the end of the word? :: whether this is a letter
        bz   r7, fit            ; check for the end of the word
        shli r3, r3, 4          ; find this letter in the font :: the letter's place in the font
        lui  r7, FONT           ; the font starts here :: where the font starts
        add  r3, r3, r7         ; find this letter in the font :: the letter's place in the font
        lw   r3, [r3]           ; look up how wide the letter is :: the letter's width
        add  r5, r5, r3         ; add the letter's width to the word :: where the word would end
        jmp  look               ; go on to the next letter
fit:    lw   r4, [r0+wide]      ; look up how wide the page is :: the width of the page
        slt  r7, r4, r5         ; would the word run past the edge? :: whether the word runs past the edge
        bz   r7, draw           ; check whether the word fits
        bz   r2, draw           ; check whether the pen is at the left edge
        call r7, line           ; start a new line :: the way back

; #Drawing a letter
draw:   lw   r3, [r1]           ; read the next character of the text :: the character
        bz   r3, done           ; check for the end of the text
        addi r1, r1, 1          ; move on to the following character :: the place in the text
        li   r7, 32             ; 32 is the code for a space :: the code for a space
        slt  r7, r7, r3         ; is it a letter, or a gap? :: whether this is a letter
        bz   r7, gap            ; check for a gap
        shli r4, r3, 4          ; find the letter in the font :: the letter's place in the font
        lui  r5, FONT           ; the font starts here :: where the font starts
        add  r4, r4, r5         ; find the letter in the font :: the letter's place in the font
        lw   r5, [r4]           ; look up how wide the letter is :: the letter's width
        add  r5, r5, r2         ; work out where the letter would end :: where the letter would end
        lw   r7, [r0+wide]      ; look up how wide the page is :: the width of the page
        slt  r7, r7, r5         ; would the letter run past the edge? :: whether the letter runs past the edge
        bz   r7, place          ; check whether the letter fits
        call r7, line           ; start a new line :: the way back
place:  shri r5, r2, 4          ; find which word of the page is under the pen :: how many words along the pen is
        add  r5, r5, r6         ; find the pen's place in page memory :: the place on the page
        sw   r1, [r0-1]         ; put the place in the text aside
        sw   r6, [r0-2]         ; put the line aside
        li   r1, -1             ; work out how much of the letter spills over :: a word of all ones
        xor  r1, r1, r2         ; work out how much of the letter spills over :: how far the spill moves
row:    addi r4, r4, 1          ; go to the next row of the letter :: the row of the letter
        lw   r7, [r4]           ; read one row of the letter from the font :: the row of ink
        bz   r7, next           ; check whether the row is empty
        shr  r3, r7, r2         ; slide the row across to where the pen is :: the row, moved to the pen
        lw   r6, [r5]           ; read what is already on the page there :: what is already on the page
        or   r6, r6, r3         ; add the letter's ink to it :: the page with the letter added
        sw   r6, [r5]           ; put it back on the page
        shl  r3, r7, r1         ; find the part that spills into the next word :: the part that spills over
        shli r3, r3, 1          ; find the part that spills into the next word :: the part that spills over
        bz   r3, next           ; check whether anything spills over
        lw   r6, [r5+1]         ; read what is already on the page there :: what is already on the page
        or   r6, r6, r3         ; add the spilled ink to it :: the page with the letter added
        sw   r6, [r5+1]         ; put it back on the page
next:   lw   r3, [r0+words]     ; look up how long a row of the page is :: the length of a row
        add  r5, r5, r3         ; go down one row on the page :: the place on the page
        andi r3, r4, 15         ; which row of the letter was that? :: the row number
        addi r3, r3, -15        ; count the rows left :: the rows left
        bnz  r3, row            ; check whether any rows are left
        lw   r1, [r0-1]         ; pick up the place in the text again :: the place in the text
        lw   r6, [r0-2]         ; pick up the line again :: the line being written
        addi r4, r4, -15        ; go back to the top of the letter :: the letter's place in the font
        lw   r3, [r4]           ; look up how wide the letter is :: the letter's width
        add  r2, r2, r3         ; move the pen past the letter :: the pen's distance from the left edge
        jmp  draw               ; go on to the next letter

; #Gaps and new lines
gap:    addi r7, r3, -10        ; 10 is the code for a new line :: whether this is a space
        bz   r7, enter          ; check for a new line
        addi r2, r2, 4          ; move the pen along for a space :: the pen's distance from the left edge
        jmp  word               ; go on to the next word
enter:  call r7, line           ; start a new line :: the way back
        jmp  word               ; go on to the next word
line:   li   r2, 0              ; bring the pen back to the left edge :: the pen's distance from the left edge
        lw   r5, [r0+words]     ; look up how long a row of the page is :: the length of a row
        shli r5, r5, 4          ; a line of text is 16 rows tall :: the size of a line
        add  r6, r6, r5         ; move down to the next line :: the line being written
        jr   r7                 ; carry on from where we left off
done:   halt                    ; stop
