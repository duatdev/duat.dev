; The whole window. This program runs for ever on the gates in src/hdl/cpu.js: it draws the page strip by strip,
; looks at what the visitor pressed, asks the guardian, and starts again.
; Memory:  0x0000 this program   0x0400 the visitor's word   0x0480 and 0x0580 the guardian's name   0x0600 what each strip holds
;          0x0700 the texts   0x1000 letters   0x2000 the picture of the gate   0x2800 large letters
;          0x4000 the page    0x6000 one strip, being drawn    0x7f00 notes to self
; The page is kept in cells of 16 x 16 dots. 16 words in a row are one cell. Cells go across, then down. A strip is 16 rows.
;
; After ";" the text before "::" says what the line does, and the text after it names the value.
; The site quotes both, so they have to stay true.
; Register r4 only ever holds where a letter's picture is, or the width of a gap. Three gates depend on that.

        jmp  main               ; skip over the settings
cols:   word 0                  ; cells across
strips: word 0                  ; strips down
guard:  word 0                  ; where this guardian's orders start
doorx0: word 0                  ; the gate's left edge, in dots
doorx1: word 0                  ; its right edge
doory0: word 0                  ; its top
doory1: word 0                  ; its bottom
doorat: word 0                  ; where it goes in a strip, in words
doorw:  word 0                  ; how many cells wide it is
n1:     word 0                  ; the guardian's own numbers
n2:     word 0
n3:     word 0
n4:     word 0
n5:     word 0
presses: word 0                 ; INPUT: goes up by one with every press
px:     word 0                  ; INPUT: where the press was, in dots from the left
py:     word 0                  ; INPUT: and from the top

; #The round
main:   sw   r0, [r0+band]      ; go back to the top of the page
        jmp  digits             ; write out the number the page may need
polled: lw   r3, [r0+presses]   ; read how often the visitor pressed :: how often you pressed
        lw   r5, [r0+seen]      ; read how often it was before :: how often it was before
        sw   r3, [r0+seen]      ; remember it
        xor  r5, r3, r5         ; is that new? :: whether that is new
        bz   r5, each           ; check for a new press
        lw   r3, [r0+px]        ; read where the press was :: how far along the press was
        lw   r5, [r0+doorx0]    ; look up where the gate starts :: the gate's left edge
        slt  r5, r3, r5         ; was it left of the gate? :: whether it was left of the gate
        bnz  r5, each           ; check whether it missed the gate
        lw   r5, [r0+doorx1]    ; look up where the gate ends :: the gate's right edge
        slt  r5, r3, r5         ; was it before the right edge? :: whether it was before the right edge
        bz   r5, each           ; check whether it missed the gate
        lw   r3, [r0+py]        ; read how far down the press was :: how far down the press was
        lw   r5, [r0+doory0]    ; look up the top of the gate :: the top of the gate
        slt  r5, r3, r5         ; was it above the gate? :: whether it was above the gate
        bnz  r5, each           ; check whether it missed the gate
        lw   r5, [r0+doory1]    ; look up the bottom of the gate :: the bottom of the gate
        slt  r5, r3, r5         ; was it above the bottom? :: whether it was above the bottom
        bz   r5, each           ; check whether it missed the gate
        lw   r3, [r0+bolt]      ; is the gate open? :: whether the gate is open
        bz   r3, knock          ; check whether the gate is open
        sw   r3, [r0+gone]      ; let the visitor through
        jmp  each               ; draw the page
knock:  lw   r3, [r0+knocks]    ; read the tally of knocks :: the knocks
        addi r3, r3, 1          ; count one more knock :: the knocks
        sw   r3, [r0+knocks]    ; write the tally down
each:   call r7, strip          ; draw one strip of the page :: the way back
        lw   r3, [r0+band]      ; which strip was that? :: the strip
        addi r3, r3, 1          ; go to the next strip :: the strip
        sw   r3, [r0+band]      ; remember which strip is next
        lw   r5, [r0+strips]    ; look up how many strips there are :: how many strips there are
        slt  r5, r3, r5         ; are any left? :: whether any strips are left
        bnz  r5, each           ; check whether any strips are left
        lw   r3, [r0+bolt]      ; is the gate open already? :: whether the gate is open
        bnz  r3, main           ; check whether the gate is open
        lw   r7, [r0+guard]     ; look up who stands here :: the guardian
        jr   r7                 ; ask the guardian

; #Writing a number
digits: lw   r3, [r0+number]    ; read the number to write out :: the number
        lui  r6, DIGITS         ; go to where the digits go :: the place for a digit
        lui  r5, TENS           ; start with the ten thousands :: the place in the tens
digit:  lw   r1, [r5]           ; ten thousand, a thousand, a hundred, ten or one :: the unit
        bz   r1, dend           ; check whether every digit is written
        li   r2, 48             ; 48 is the code for 0 :: the digit
more:   slt  r7, r3, r1         ; is the rest smaller than the unit? :: whether the rest is smaller
        bnz  r7, counted        ; check whether the unit still fits
        sub  r3, r3, r1         ; take one unit away :: the rest of the number
        addi r2, r2, 1          ; count it :: the digit
        jmp  more               ; try again
counted: li r7, 48             ; 48 is the code for 0 :: the code for 0
        xor  r7, r7, r2         ; is this digit a zero? :: whether the digit is not a zero
        bnz  r7, keep           ; check for a zero
        lui  r7, DIGITS         ; go to where the digits start :: where the digits start
        xor  r7, r7, r6         ; is this the first digit? :: whether this is the first digit
        bnz  r7, keep           ; check whether it is the first digit
        addi r7, r1, -1         ; is this the last place? :: whether this is the last place
        bnz  r7, skip           ; leave out zeros at the front
keep:   sw   r2, [r6]           ; write the digit down
        addi r6, r6, 1          ; go to the next place :: the place for a digit
skip:   addi r5, r5, 1          ; go to the next smaller unit :: the place in the tens
        jmp  digit              ; work out the next digit
dend:   sw   r0, [r6]           ; mark the end of the number
        jmp  polled             ; look at what the visitor did

; #Clearing a strip
strip:  sw   r7, [r0+back]      ; remember the way back
        lui  r6, BUF            ; go to the strip being drawn :: the place in the strip
        lw   r5, [r0+cols]      ; count its cells :: the cells left
wipe:   sw   r0, [r6]           ; wipe a row of dots
        sw   r0, [r6+1]         ; wipe a row of dots
        sw   r0, [r6+2]         ; wipe a row of dots
        sw   r0, [r6+3]         ; wipe a row of dots
        sw   r0, [r6+4]         ; wipe a row of dots
        sw   r0, [r6+5]         ; wipe a row of dots
        sw   r0, [r6+6]         ; wipe a row of dots
        sw   r0, [r6+7]         ; wipe a row of dots
        sw   r0, [r6+8]         ; wipe a row of dots
        sw   r0, [r6+9]         ; wipe a row of dots
        sw   r0, [r6+10]        ; wipe a row of dots
        sw   r0, [r6+11]        ; wipe a row of dots
        sw   r0, [r6+12]        ; wipe a row of dots
        sw   r0, [r6+13]        ; wipe a row of dots
        sw   r0, [r6+14]        ; wipe a row of dots
        sw   r0, [r6+15]        ; wipe a row of dots
        addi r6, r6, 16         ; go to the next cell :: the place in the strip
        addi r5, r5, -1         ; count the cells left :: the cells left
        bnz  r5, wipe           ; check whether any cells are left

; #Finding the words
        lw   r3, [r0+band]      ; which strip is this? :: the strip
        shli r3, r3, 3          ; find its entry in the plan :: the place in the plan
        lui  r6, ROWS           ; the plan of the page starts here :: where the plan starts
        add  r6, r6, r3         ; find its entry in the plan :: the place in the plan
        lw   r3, [r6+2]         ; look up how far right the words may go :: the right edge
        sw   r3, [r0+edge]      ; put it aside
        lw   r3, [r6+3]         ; look up how large the letters are :: the size of the letters
        sw   r3, [r0+size]      ; put it aside
        lw   r3, [r6+4]         ; look up which part of the gate is here :: this strip of the gate
        sw   r3, [r0+tiles]     ; put it aside
        lw   r3, [r6+6]         ; look up the same part of the open gate :: this strip of the open gate
        sw   r3, [r0+wideopen]  ; put it aside
        lw   r3, [r6+5]         ; look up where the strip goes on the page :: the place on the page
        sw   r3, [r0+dest]      ; put it aside
        lw   r2, [r6+1]         ; put the pen at the left edge :: the pen's distance from the left edge
        lw   r1, [r6]           ; look up which text is here :: the number of the text
        bz   r1, goon           ; check whether a text starts here
        shli r1, r1, 1          ; every text has two versions :: the place in the list of texts
        lw   r3, [r0+bolt]      ; is the gate open? :: whether the gate is open
        bz   r3, pick           ; check whether the gate is open
        addi r1, r1, 1          ; take the version for an open gate :: the place in the list of texts
pick:   lui  r3, TEXTS          ; the list of texts starts here :: where the list of texts starts
        add  r1, r1, r3         ; find the text in the list :: the place in the list of texts
        lw   r1, [r1]           ; look up where the text starts :: the place in the text
        jmp  word               ; start writing
goon:   lw   r1, [r0+next]      ; go on where the last strip stopped :: the place in the text

; #Measuring the next word
word:   mov  r6, r1             ; look ahead from the current character :: the place being looked at
        mov  r5, r2             ; measure from where the pen is :: where the word would end
look:   lw   r3, [r6]           ; look at a character of the next word :: the character
        addi r6, r6, 1          ; look one character further :: the place being looked at
        li   r7, 32             ; 32 is the code for a space :: the code for a space
        slt  r7, r7, r3         ; is this a letter, or the end of the word? :: whether this is a letter
        bz   r7, fit            ; check for the end of the word
        shli r4, r3, 4          ; find this letter's picture :: the place of the letter's picture
        lui  r7, FONT           ; the pictures start here :: where the pictures start
        add  r4, r4, r7         ; find this letter's picture :: the place of the letter's picture
        lw   r3, [r4]           ; look up how wide the letter is :: the letter's width
        add  r5, r5, r3         ; add the letter's width to the word :: where the word would end
        lw   r7, [r0+size]      ; how large are the letters? :: the size of the letters
        bz   r7, look           ; check for large letters
        add  r5, r5, r3         ; large letters are twice as wide :: where the word would end
        jmp  look               ; go on to the next letter
fit:    lw   r3, [r0+edge]      ; look up how far right the words may go :: the right edge
        slt  r7, r3, r5         ; would the word run past the edge? :: whether the word runs past the edge
        bnz  r7, full           ; check whether the word fits

; #Drawing a letter
draw:   lw   r3, [r1]           ; read the next character of the text :: the character
        li   r7, 32             ; 32 is the code for a space :: the code for a space
        slt  r7, r7, r3         ; is it a letter, or a gap? :: whether this is a letter
        bz   r7, gap            ; check for a gap
        addi r1, r1, 1          ; move on to the following character :: the place in the text
        lui  r7, FONT           ; the pictures start here :: where the pictures start
        shli r4, r3, 4          ; find the letter's picture :: the place of the letter's picture
        add  r4, r4, r7         ; find the letter's picture :: the place of the letter's picture
seek:   lw   r3, [r4]           ; look up how wide the letter is :: the letter's width
        sw   r3, [r0+wide]      ; put the width aside
        sw   r1, [r0+place]     ; put the place in the text aside
        lw   r7, [r0+size]      ; how large are the letters? :: the size of the letters
        bnz  r7, large          ; check for large letters
        addi r5, r4, 1          ; go to the first row of the picture :: the row of the letter
        call r7, stamp          ; put the letter in the strip :: the way back
drawn:  lw   r1, [r0+place]     ; pick up the place in the text again :: the place in the text
        lw   r3, [r0+wide]      ; pick up the width again :: the letter's width
        add  r2, r2, r3         ; move the pen past the letter :: the pen's distance from the left edge
        lw   r7, [r0+size]      ; how large are the letters? :: the size of the letters
        bz   r7, draw           ; go on to the next letter, unless this one is large
        add  r2, r2, r3         ; large letters are twice as wide :: the pen's distance from the left edge
        jmp  draw               ; go on to the next letter
large:  shli r5, r4, 2          ; large pictures are four times the size :: the row of the letter
        lui  r3, SWAP           ; they are kept in another place :: the way to the large pictures
        xor  r5, r5, r3         ; find the large picture :: the row of the letter
        addi r7, r7, -1         ; is this strip the top half? :: whether this is the lower half
        bz   r7, upper          ; check which half this strip shows
        li   r7, 32             ; the lower half is 32 rows further on :: the size of half a picture
        add  r5, r5, r7         ; go to the lower half :: the row of the letter
upper:  call r7, stamp          ; put the left part in the strip :: the way back
        addi r2, r2, 16         ; move along for the right part :: the pen's distance from the left edge
        call r7, stamp          ; put the right part in the strip :: the way back
        addi r2, r2, -16        ; move the pen back again :: the pen's distance from the left edge
        jmp  drawn              ; finish the letter
round:  jmp  main               ; begin the next round

; #Putting ink in the strip
stamp:  sw   r7, [r0+ret]       ; remember the way back
        shri r6, r2, 4          ; which cell is under the pen? :: how many cells along the pen is
        shli r6, r6, 4          ; every cell is 16 rows :: the place in the strip
        lui  r3, BUF            ; the strip starts here :: where the strip starts
        add  r6, r6, r3         ; find the cell under the pen :: the place in the strip
        andi r3, r5, 15         ; which row does the picture start on? :: the row number
        add  r6, r6, r3         ; go to that row of the cell :: the place in the strip
row:    lw   r7, [r5]           ; read one row of the letter's picture :: the row of ink
        addi r5, r5, 1          ; go to the next row of the picture :: the row of the letter
        bz   r7, blank          ; check whether the row is empty
        shr  r3, r7, r2         ; slide the row across to where the pen is :: the row moved to the pen
        lw   r1, [r6]           ; read what is already in the strip there :: what is already on the page
        or   r1, r1, r3         ; add the letter's ink to it :: the page with the letter added
        sw   r1, [r6]           ; put it back in the strip
        li   r1, -1             ; work out how much of the letter spills over :: a word of all ones
        xor  r1, r1, r2         ; work out how much of the letter spills over :: how far the spill moves
        shl  r3, r7, r1         ; find the part that spills into the next cell :: the part that spills over
        shli r3, r3, 1          ; find the part that spills into the next cell :: the part that spills over
        bz   r3, blank          ; check whether anything spills over
        lw   r1, [r6+16]        ; read what is already in the next cell :: what is already on the page
        or   r1, r1, r3         ; add the spilled ink to it :: the page with the letter added
        sw   r1, [r6+16]        ; put it back in the strip
blank:  addi r6, r6, 1          ; go down one row in the strip :: the place in the strip
        andi r3, r5, 15         ; which row of the picture is next? :: the row number
        bnz  r3, row            ; check whether any rows are left
        lw   r7, [r0+ret]       ; look up the way back :: the way back
        jr   r7                 ; go back to what we were doing

; #Gaps, new lines and other people's words
gap:    bz   r3, ended          ; check for the end of the text
        addi r1, r1, 1          ; move on to the following character :: the place in the text
        addi r7, r3, -10        ; 10 is the code for a new line :: whether this is not a new line
        bz   r7, full           ; check for a new line
        addi r7, r3, -32        ; 32 is the code for a space :: whether this is not a space
        bnz  r7, aside          ; check for a space
        li   r4, 4              ; a gap is four dots wide :: the width of the gap
leave:  add  r2, r2, r4         ; move the pen along for the gap :: the pen's distance from the left edge
        lw   r7, [r0+size]      ; how large are the letters? :: the size of the letters
        bz   r7, word           ; check for large letters
        add  r2, r2, r4         ; large letters have large gaps :: the pen's distance from the left edge
        jmp  word               ; go on to the next word
aside:  sw   r1, [r0+after]     ; remember to come back to this text
        addi r7, r3, -1         ; is it the number, or your word? :: whether it is your word
        lui  r1, DIGITS         ; the number is kept here :: the place in the text
        bz   r7, word           ; check whether it is the number
        lui  r1, TYPED          ; your word is kept here :: the place in the text
        jmp  word               ; write it
ended:  lw   r1, [r0+after]     ; is there a text to go back to? :: the place in the text
        sw   r0, [r0+after]     ; forget it again
        bnz  r1, word           ; check whether there is a text to go back to
        lui  r1, NOTHING        ; there is nothing more to write :: the place in the text
full:   sw   r1, [r0+next]      ; the next strip goes on from here

; #The picture of the gate
        lw   r1, [r0+tiles]     ; which part of the gate is here? :: this strip of the gate
        bz   r1, copied         ; check whether the gate is here
        lw   r3, [r0+bolt]      ; is the gate open? :: whether the gate is open
        bz   r3, hang           ; check whether the gate is open
        lw   r1, [r0+wideopen]  ; take the picture of the open gate :: this strip of the gate
hang:   lui  r6, BUF            ; the strip starts here :: where the strip starts
        lw   r3, [r0+doorat]    ; look up where the gate stands :: where the gate stands
        add  r6, r6, r3         ; go there :: the place in the strip
        lw   r2, [r0+doorw]     ; count its cells :: the cells left
cell:   lw   r5, [r1]           ; find the picture of this cell :: the place in the picture
        li   r7, 4              ; a cell is four times four rows :: the quarters left
fourth: lw   r3, [r5]           ; read a row of the picture :: a row of the gate
        sw   r3, [r6]           ; put it in the strip
        lw   r3, [r5+1]         ; read a row of the picture :: a row of the gate
        sw   r3, [r6+1]         ; put it in the strip
        lw   r3, [r5+2]         ; read a row of the picture :: a row of the gate
        sw   r3, [r6+2]         ; put it in the strip
        lw   r3, [r5+3]         ; read a row of the picture :: a row of the gate
        sw   r3, [r6+3]         ; put it in the strip
        addi r5, r5, 4          ; go on in the picture :: the place in the picture
        addi r6, r6, 4          ; go on in the strip :: the place in the strip
        addi r7, r7, -1         ; count the quarters left :: the quarters left
        bnz  r7, fourth         ; check whether any are left
        addi r1, r1, 1          ; go to the next cell of the gate :: this strip of the gate
        addi r2, r2, -1         ; count the cells left :: the cells left
        bnz  r2, cell           ; check whether any are left

; #Putting the strip on the page
copied: lui  r5, BUF            ; the strip starts here :: the place in the strip
        lw   r6, [r0+dest]      ; look up where it goes :: the place on the page
        lw   r2, [r0+cols]      ; count its cells :: the cells left
        shli r2, r2, 1          ; two halves to a cell :: the halves left
copy:   lw   r3, [r5]           ; read a row of dots from the strip :: a row of dots on the page
        sw   r3, [r6]           ; put it on the page
        lw   r3, [r5+1]         ; read a row of dots from the strip :: a row of dots on the page
        sw   r3, [r6+1]         ; put it on the page
        lw   r3, [r5+2]         ; read a row of dots from the strip :: a row of dots on the page
        sw   r3, [r6+2]         ; put it on the page
        lw   r3, [r5+3]         ; read a row of dots from the strip :: a row of dots on the page
        sw   r3, [r6+3]         ; put it on the page
        lw   r3, [r5+4]         ; read a row of dots from the strip :: a row of dots on the page
        sw   r3, [r6+4]         ; put it on the page
        lw   r3, [r5+5]         ; read a row of dots from the strip :: a row of dots on the page
        sw   r3, [r6+5]         ; put it on the page
        lw   r3, [r5+6]         ; read a row of dots from the strip :: a row of dots on the page
        sw   r3, [r6+6]         ; put it on the page
        lw   r3, [r5+7]         ; read a row of dots from the strip :: a row of dots on the page
        sw   r3, [r6+7]         ; put it on the page
        addi r5, r5, 8          ; go on in the strip :: the place in the strip
        addi r6, r6, 8          ; go on on the page :: the place on the page
        addi r2, r2, -1         ; count the halves left :: the halves left
        bnz  r2, copy           ; check whether any are left
        lw   r7, [r0+back]      ; look up the way back :: the way back
        jr   r7                 ; go back to what we were doing

; #The Lamp
glamp:  lw   r3, [r0+n1]        ; look at my lamp :: my lamp
        bz   r3, shut           ; is it dark? Then nobody passes
        jmp  open               ; it is lit

; #The Name
gname:  lui  r1, TYPED          ; go to your word :: the place in your word
        lui  r2, NAME           ; go to my name :: the place in my name
same:   lw   r3, [r1]           ; read a letter of yours :: your letter
        lw   r6, [r2]           ; read a sign of mine :: my sign
        xor  r5, r3, r6         ; look for what is different :: the difference
        bnz  r5, shut           ; is anything different? Then nobody passes
        bz   r6, open           ; is that the end of my name?
        addi r1, r1, 1          ; go to your next letter :: the place in your word
        addi r2, r2, 1          ; go to my next sign :: the place in my name
        jmp  same               ; compare the next two

; #The Knocks
gknock: lw   r3, [r0+knocks]    ; read how often you knocked :: your knocks
        lw   r6, [r0+n1]        ; read how many I want :: the knocks I want
tally:  sw   r3, [r0+knocks]    ; write the tally down
        sw   r3, [r0+number]    ; write it on the page as well
        slt  r5, r3, r6         ; are there too few? :: whether there are too few
        bnz  r5, shut           ; too few? Then nobody passes
        lw   r3, [r0+knocks]    ; count again, to be sure :: your knocks
        slt  r5, r3, r6         ; are there still too few? :: whether there are too few
        bnz  r5, shut           ; too few? Then nobody passes
        jmp  open               ; that is enough

; #Opening and shutting
shut:   sw   r0, [r0+bolt]      ; push the bolt home
        jmp  round              ; begin the next round
open:   li   r3, 1              ; the gate is open :: the bolt
        sw   r3, [r0+bolt]      ; draw the bolt back
        jmp  round              ; begin the next round

; #Weighing the page
gpage:  lui  r1, PAGE           ; go to the top of the page :: the place on the page
        li   r2, 0              ; empty the scales :: the weight
        lw   r3, [r0+n2]        ; count the words of the page :: the words left
heft:   lw   r6, [r1]           ; pick up some ink :: the ink
        shli r5, r2, 1          ; turn the scales :: the turned weight
        shri r2, r2, 7          ; turn the scales :: the weight
        xor  r2, r2, r5         ; turn the scales :: the weight
        add  r2, r2, r6         ; put the ink on the scales :: the weight
        addi r1, r1, 1          ; go on along the page :: the place on the page
        addi r3, r3, -1         ; count what is left :: the words left
        bnz  r3, heft           ; check whether any is left
        lw   r6, [r0+n1]        ; read what the page should weigh :: the right weight
        xor  r5, r2, r6         ; look for what is different :: the difference
        bnz  r5, shut           ; is anything different? Then nobody passes
        jmp  open               ; the page is as I want it

; #The Wall
gwall:  li   r3, 0              ; think of nothing :: nothing
deny:   jmp  shut               ; turn everyone away
hall:   jmp  open               ; the way into my hall, for those already inside

; #The Bolt
gbolt:  li   r6, 1              ; leave the gate open :: the bolt
        sw   r6, [r0+ajar]      ; leave the gate open
        li   r5, 6              ; walk away :: the steps left
walk:   addi r5, r5, -1         ; take a step :: the steps left
        bnz  r5, walk           ; check whether any steps are left
        li   r6, 0              ; turn back and bolt it :: the bolt
bolted: sw   r6, [r0+ajar]      ; turn back and bolt it
        lw   r6, [r0+ajar]      ; try the gate :: the bolt
        bz   r6, shut           ; is it bolted? Then nobody passes
        jmp  open               ; it was never bolted

; #The Scales
gscale: lui  r1, TYPED          ; go to your word :: the place in your word
        li   r2, 0              ; empty the scales :: the weight
weigh:  lw   r3, [r1]           ; take a letter :: your letter
        bz   r3, sum            ; check for the end of the word
        add  r2, r2, r3         ; put it on the scales :: the weight
twice:  add  r2, r2, r3         ; put it on again :: the weight
        addi r1, r1, 1          ; go to the next letter :: the place in your word
        jmp  weigh              ; weigh the next one
sum:    sw   r2, [r0+number]    ; write the weight on the page
        andi r5, r2, 1          ; is it an odd number? :: whether it is odd
        bz   r5, shut           ; is it even? Then nobody passes
        jmp  open               ; it is odd

; #Two Guards
gtwo:   lui  r1, TYPED          ; go to your word :: where your word is
        lui  r2, NAME           ; go to our name :: where our name is
both:   lw   r3, [r1]           ; read a letter of yours :: your letter
        lw   r6, [r2]           ; read a sign of ours :: our sign
        xor  r5, r3, r6         ; the first guard looks for what is different :: the difference
        bnz  r5, shut           ; does the first guard see a difference? Then nobody passes
        slt  r5, r3, r6         ; the second guard asks if yours is less :: whether yours is less
        slt  r7, r6, r3         ; the second guard asks if ours is less :: whether ours is less
        or   r5, r5, r7         ; put the two answers together :: whether they differ
        bnz  r5, shut           ; does the second guard see a difference? Then nobody passes
        bz   r6, open           ; is that the end of our name?
        addi r1, r1, 1          ; go to your next letter :: where your word is
        addi r2, r2, 1          ; go to our next sign :: where our name is
        jmp  both               ; compare the next two

; #The Eyes
geyes:  call r7, eyes           ; test my eyes :: the way back
        lui  r1, TYPED          ; go to your word :: where your word is
        lui  r2, NAME2          ; go to my name :: where my name is
read:   lw   r3, [r1]           ; read a letter of yours :: your letter
        lw   r6, [r2]           ; read a sign of mine :: my sign
        xor  r5, r3, r6         ; look for what is different :: the difference
        bnz  r5, shut           ; is anything different? Then nobody passes
        bz   r6, over           ; is that the end of my name?
        addi r1, r1, 1          ; go to your next letter :: where your word is
        addi r2, r2, 1          ; go to my next sign :: where my name is
        jmp  read               ; compare the next two
over:   call r7, eyes           ; test my eyes again :: the way back
        jmp  open               ; nothing is wrong with them
eyes:   lw   r3, [r0+n1]        ; read a sign :: the first sign
        lw   r6, [r0+n2]        ; read one that is a single lamp away :: the other sign
        xor  r5, r3, r6         ; look for what is different :: the difference
        bz   r5, shut           ; can I see it? If not, nobody passes
        lw   r6, [r0+n3]        ; read what that must be :: the right difference
        xor  r5, r5, r6         ; compare :: the error
        bnz  r5, shut           ; is it that lamp and no other? If not, nobody passes
        lw   r3, [r0+n4]        ; read a pattern :: the pattern
        lw   r6, [r0+n5]        ; read its opposite :: the opposite
        xor  r5, r3, r6         ; look for what is different :: the difference
        addi r5, r5, 1          ; every lamp should be lit, and one more makes none :: the error
        bnz  r5, shut           ; can I see every lamp? If not, nobody passes
        jr   r7                 ; my eyes are good
