# Films of the page

Short films in 3840 x 2160 with 60 pictures a second, taken a picture at a time. A film is not a recording: the page's clock stands until a picture is finished and taken, then goes on by exactly 1/60 s. So a
picture may take seconds to draw and the film is smooth all the same. No words are put into the picture; they are in a file beside it (.srt) that a viewer switches on.

| File | What it does |
|---|---|
| `films/*.mjs` | the films: what the hand does, in order, like a person who uses the page. A film stops with the reason where a step does not lead on |
| `film.mjs` | takes one film: `node film.mjs FILM.mjs OUT --url http://127.0.0.1:PORT/`. Started again it goes through the film without taking pictures up to where it stopped, and on from there |
| `clock.js` | the clock, put into the page before anything else runs: `performance.now`, `Date`, timers, `requestAnimationFrame`, transitions and animations. Also the pointer that is drawn |
| `ease.mjs`, `pace.mjs` | how the pointer, the typing and the camera move; how fast a cut goes by. Pure, with numbers that `test_film.mjs` holds them to |
| `in_box.sh` | a demo service on a copy of the console in empty folders, then one film |
| `all_films.sh` | all films one after the other, for hours and by itself: takes, encodes, looks each through, puts it into its folder and deletes the pictures |
| `flashes.mjs` | looks for a page that was half changed for a picture or two: `node flashes.mjs OUT/draft` after `--draft 1` |
| `upload_text.mjs` | the title, description and chapters for the upload |
| `Dockerfile` | what is needed besides: Debian's Chromium, Mesa, ffmpeg, Python, Node. 1.3 GB |
| `record.mjs`, `make_video.sh` | the older recorder, in real time |

**In the page** there are two small switches for this, both by `window.convomillFilm`, which is not there otherwise: the 3D view (`simulator/viewer.js`) draws every picture whole, with every pixel and ray and in
strips that are waited for (`rows`), or none at all (`skip`); and Simulate goes by the film's own pace (`pace`, seconds to share). While something is waited for (`free`) the page draws as always.

**What is waited for.** What is asked of the service is in the next picture. Where something is made, a second or so of it is filmed (`work(done, { show })`) and the rest of the wait is cut out. A press with `{ loads: true }` shuts a gate:
answers, workers and the part engine wait behind it until the next `until`, `work`, `rest` or `ways`, so that what they bring is there whole and at once. Dates are left empty.

**How long a picture takes.** The view is drawn once for each picture, when all has moved. One ray goes through every pixel, and all four only where the picture is not even, in squares of four pixels: that
takes a third to a half of the time, and next to four rays everywhere fewer than one value in ten thousand differs by more than 4 of 255 (`convomillFilm.rays = 4` draws the old way, to compare). What remains is
the display's work for the exact picture, more the more cuts lie one over the other, and 0.2 s to take and write it. The log says the milliseconds.

**The pace of a cut.** The tool goes over the picture at an even speed instead of an even time: clearing 1.45 times quicker, holes at a third, the last tool of a holding at 0.7, a turn in the vise 2.4 s. Between two pictures
it goes 7.5 % of the block's diagonal at most, and the cut takes longer where that needs it.

**It says so aloud** (`!!!`) when a picture is missing, the same as the one before while something moves, not at its sharpest, or when the service did not answer in time.

## Look at a film in a minute

`--draft 40` takes only every 40th picture, small, into `OUT/draft`. `--last 60` stops after 60 new pictures in full size.

    bash in_box.sh films/1-example.mjs /tmp/one --gpu as-is --draft 40

## All of them on a server

In a container that is thrown away, with 5 of its threads, behind everything else, and with the Intel graphics (`--gpu intel`; `GPU=software` if there are none: the same picture, very slowly). WORK gets some 8 GB for each film while it is made.

    docker build -t convomill-film:1 online-copy/make-films
    docker run -d --rm --init --name convomill-films --cpus 5 --cpu-shares 128 --memory 8g --shm-size 1g --device /dev/dri/renderD128 --group-add $(stat -c %g /dev/dri/renderD128) \
      --user $(id -u):$(id -g) -e HOME=/tmp -v TREE:/tree:ro -v WORK:/w -v VIDEOS:/videos convomill-film:1 nice -n 15 ionice -c3 bash /tree/online-copy/make-films/all_films.sh /w /videos

`WORK/state.txt` says how far it is and ends with DONE or FAILED, `WORK/log.txt` has the rest. The same command goes on where it stopped. A film whose script or whose page has not changed is not taken again.

## Storyboards

The seconds are where each step begins, about.

### ConvoMill 1 - Pick an example and cut it (1:00)

| s | |
|---|---|
| 0 | a finished part is open; the Library opens and is scrolled |
| 6 | a sprocket with 20 teeth is picked; it is pulled round with the mouse |
| 9 | 2 Cuts: its eight tools and their times |
| 11 | Simulate: facing, the hub, bore and keyway, holes, the teeth and their bevel; soft jaws; over, the other side; the camera goes slowly round |
| 57 | the finished sprocket turns |

### ConvoMill 2 - Build a part by hand (1:00)

| s | |
|---|---|
| 0 | New (the open part stays in the view), Just a block of metal: a plate from above |
| 5 | a pocket is pulled open, then a circle of holes, a bore in its middle (its diameter is typed), a slot |
| 23 | 3D: the part turns |
| 26 | block and how it is held, Make it |
| 32 | 2 Cuts: several ways to make it, with their minutes. The one with one end mill for all holes is taken: 12 minutes instead of 15 |
| 37 | Simulate: pocket, slot, holes, edges |
| 57 | the finished part turns |

### ConvoMill 3 - From a STEP file to the finished part (0:50)

| s | |
|---|---|
| 0 | New, A drawing or 3D model: a motor plate, drawn for this film (`films/parts/motor_plate.py`) |
| 4 | the model turns |
| 10 | block and how it is held, Make it; the cut matches the part; its tools |
| 22 | Simulate: the seat, the pocket with its slot, holes, outline |
| 46 | the finished part turns |

### ConvoMill 4 - A part cut from four sides (1:00)

| s | |
|---|---|
| 0 | a sensor mount turns: something on its top, front and right side |
| 11 | 2 Cuts: four holdings in the vise, worked out by themselves |
| 21 | Simulate: its top; over; the seat below; stood up; the threads in the front; the vise turned; the slot in the right side |
| 55 | the finished part turns |

### ConvoMill 5 - Change a size, get the drawing and a price (0:56)

| s | |
|---|---|
| 0 | a heat sink with five slots; 7 is typed, and the top says Not saved; Make it: made anew under a name of its own, Saved |
| 8 | Simulate; the finished heat sink |
| 33 | 3 Program: the drawing with its sizes; the setup sheet |
| 45 | the price, for ten; Put in a quote; the quote |

### ConvoMill 6 - Several parts from one plate (0:55)

| s | |
|---|---|
| 0 | New, Several parts from one plate: a star knob, a heat sink and a bearing housing are chosen and lie side by side |
| 12 | the plate, how it is held, Make it |
| 19 | Simulate: one tool does its work on all three before the next one comes; at last round each of them, but for the small bridges that hold it |
| 50 | the finished plate turns |
