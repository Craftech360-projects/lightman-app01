# Wipro Museum AV Installation — Complete App Catalog

108 installations across 12 museum zones, abstracted into **6 reusable templates + 5 custom apps + 3 borderline custom builds**.

---

## APP 1 — MONOPHONE AUDIO PLAYER (~26 installations)

**What it does:** No screen, or screen shows static artwork. User picks up a physical handset → 1-second delay → audio story plays. Put handset down → audio stops, resets. Supports single-story (one monophone = one story) or multi-story (physical buttons to select between stories on the same handset).

**Config options:**
- `mode`: `single` (one story per handset) or `multi` (button-selected stories)
- `delay`: startup delay in seconds (default 1s for pickup-to-ear time)
- `loop`: whether story auto-replays or waits for re-pickup
- `welcomeMessage`: optional intro audio before button selection (multi mode)

| AV Code | Content | Zone | Notes |
|---------|---------|------|-------|
| D-AV03 | People Garden | Ambition | Multi-button: welcome message invites user to press buttons, each plays a different audio file. 3-second mute gap between stories, then welcome repeats. |
| F-AV01 | AHP audio clip — sunflower wholesale to retail strategy | Consumer Care | Single story. Monophone with surrounding artwork/text scenography. |
| F-AV04 | 4 anecdotes of integrity (edited from existing tapes) | Consumer Care | Single story per handset. |
| F-AV09 | 2 audio stories, 2-3 minutes each | Consumer Care | Could be single or multi-button depending on UX decision. |
| F-AV16 | Sumit Keshan audio / Founder stories | Consumer Care | Single story. |
| F-AV18 | Anil Chugh on food business | Consumer Care | Single story. |
| G-AV03, G-AV04 | WIN employees' voices | WIN | Could be single or multi-button. |
| G-AV06 | WIN employees' voices | WIN | Single story. |
| G-AV10 | WIN employees' voices | WIN | Could be single or multi-button. |
| H-AV01 | Audio Stories — People's Voice | IT Pre 2000 | Could be single or multi-button. |
| H-AV03 | People's Voices | IT Pre 2000 | Single story. | 

| H-AV06 | Ram Agrawal on Wipro Peripherals | IT Pre 2000 | Single story. |
| H-AV07a | Girish Elchuri Story | IT Pre 2000 | Single story. |
| H-AV07c | Victor Jayakar story | IT Pre 2000 | Single story. |
| H-AV08b | Prakash Mutalik Story | IT Pre 2000 | Single story. |
| H-AV09a, H-AV09b, H-AV09c | Hari Shetty, Revathi Kasturi & KR Sanjeev stories | IT Pre 2000 | Single story per handset. |
| H-AV10b | Jack Welch Story | IT Post 2000 | Single story. |
| H-AV10d | Nagamani Murthy | IT Post 2000 | Single story. |
| H-AV12a | 4 Audio Stories | IT Post 2000 | Multi-button. |
| H-AV12b | Audio Story | IT Post 2000 | Single story. |
| H-AV12c | Audio Stories X 2 | IT Post 2000 | Could be multi-button. |
| H-AV13a | Audio Stories X 2 | IT Post 2000 | Single story. |
| H-AV13c | Audio Stories X 2 | IT Post 2000 | Single story. |
| J-AV01 | PSN talking about Wipro's circles of responsibility | Azim Premji Foundation | Single story. |
| F-AV24 | Audio stories | Consumer Care | **UNCONFIRMED** — present in master design but absent in AV brief. |
| F-AV25 | Audio stories | Consumer Care | **UNCONFIRMED** — present in master design but absent in AV brief. |

---

## APP 2 — MONOPHONE VIDEO+AUDIO PLAYER (~24 installations)

**What it does:** Screen shows a poster/artwork frame as idle state. User picks up handset → 1-second delay → fade-through transition → video plays on screen with audio routed to handset speaker. Put handset down → video stops, dissolves to black, returns to poster frame. Some variants have physical buttons to select between multiple videos. Some have background video walls that loop independently while foreground screens respond to handset.

**Config options:**
- `idleFrame`: poster image or first frame of video
- `transition`: fade type (color change, exposure change, dissolve)
- `delay`: startup delay (default 1s)
- `selectionMode`: `single` (one video) or `button` (physical button selects video)
- `backgroundLoop`: optional always-playing background video (for wall installations)

| AV Code | Content | Zone | Screen | Notes |
|---------|---------|------|--------|-------|
| B-AV02 | Chairman's Welcome Note | Wipro Experiences | 24" | First frame is still with text/title. Sensor triggers fade-through-color transition, video plays, fades to black, returns to still. |
| F-AV02 | The Vanaspati Story | Consumer Care | 22" CRT, 720×576, 4:3 | Old-looking artwork as idle frame. Two UX options: pickup-triggered or always-looping video with optional handset audio. |
| F-AV07 | Santoor TV Commercials | Consumer Care | 13" × 8 screens | Button-based selection — user picks up handset, presses physical button to choose which commercial plays. Hard-wired to labeled buttons, content not easily changeable. |
| F-AV07.1 | Vineet Agarwal on Unza Santoor | Consumer Care | 24" | Standard poster → video → poster flow. |
| F-AV10 | Glucovita & Chandrika | Consumer Care | 13" touch | Open question: should this be converted to touch-only? Currently touch screen with monophone. |
| F-AV11 | Vineet Agarwal on Unza | Consumer Care | 24" | Standard flow. |
| F-AV12 | Spirit of Wipro-Unza Video | Consumer Care | 13" touch | Standard flow. |
| F-AV15 | Vineet Agarwal on Unza | Consumer Care | 24" | Standard flow. |
| F-AV19 | Vineet Agarwal on Unza | Consumer Care | 13" | Standard flow. |
| G-AV14a | Pratik Kumar — Head WIN Business | WIN | 13" | Standard flow. |
| H-AV02 | Making of the First Computer | IT Pre 2000 | 13" × 2 | Standard flow. |
| H-AV08a | Instaplan Story | IT Pre 2000 | 24" touch | Standard flow. |
| H-AV13b | CMM | IT Post 2000 | 13" touch | Standard flow. |
| H-AV13d | Six Sigma | IT Post 2000 | 13" | Standard flow. |
| H-AV14b | From Bombay to Bangalore | IT Post 2000 | 24" | Standard flow. |
| H-AV19a | Engineering Momentum | IT Post 2000 | 55", 5120×2880 | Highest resolution in the museum. Standard flow. |
| H-AV19c | Wipro Ventures | IT Post 2000 | — | Split-screen interface with video and audio playback options, background video loops. More complex than standard. |
| H-AV20a, H-AV20b | Early Bets on Design | IT Post 2000 | 55" × 4 wall | Background video loops independently; monophone audio stories play separately as foreground experience. |
| H-AV20c, H-AV20d | Big Bets & Strategic Investments | IT Post 2000 | 55" × 6 wall | Background video loops; foreground screens do standard poster → video → poster on handset pickup. |
| H-AV21a, H-AV21b | Brand and Identity | IT Post 2000 | 55" × 6 wall | Background video loops with choreographed foreground sync. Touch table interaction mentioned. |
| H-AV22a | Reinvention Intro | IT Post 2000 | 24" | Standard flow. |
| H-AV22b | Bold Bets on AI | IT Post 2000 | 24" | Standard flow. |
| I-AV01A | Rishad Premji's Video/Culture Conversations | Spirit of Wipro | 24" | Standard flow. Content to be edited from existing clips + new footage. |

---

## APP 3 — TOUCH CAROUSEL GALLERY (~18 installations)

**What it does:** Auto-playing slideshow of images/videos with dissolve transitions. Configurable per-slide timing. On touch → pause → reveal bottom carousel (iOS Photos-style). User swipes through thumbnails to jump to any item. After 5 seconds of no selection, carousel hides. After 30 seconds of no touch, resumes auto-play from last viewed item.

**Config options:**
- `slideDuration`: per-slide display time in seconds (default 10-15s)
- `transition`: dissolve type and duration
- `mediaItems`: ordered list of images and/or videos
- `carouselTimeout`: seconds before carousel auto-hides (default 5s)
- `inactivityTimeout`: seconds before auto-resume (default 30s)

| AV Code | Content | Zone | Screen | Notes |
|---------|---------|------|--------|-------|
| C-AV01 | MHHP's Role in National Building | Prologue | Projector, 1920×1200 | Timed animated scroll with transparent background. |
| C-AV02 | MHHP's Role in National Building | Prologue | 13" touch | Standard carousel with photos + videos mix. |
| C-AV03 | Dr. Gulbanoo Premji | Prologue | 13" touch | Standard carousel. |
| D-AV02 | Digitized copies of artefacts/speeches | Ambition | 13" touch | Continuous scroll of speech document. 30s inactivity → dissolve to first frame. |
| D-AV06 | Bamboo Quotes | Ambition | 13" touch | Scrollable quotes content for quotes not on physical bamboos. |
| F-AV03 | PS PAI Images | Consumer Care | 13" touch | Simple 10-15s dissolve photo slideshow with carousel on touch. |
| F-AV14 | LD Waxson images | Consumer Care | 13" touch | Standard carousel. |
| F-AV18A | Nirapara Photos/videos | Consumer Care | 13" touch | Standard carousel. |
| F-AV20, F-AV21, F-AV23 | Lighting and furniture product images/brochures/videos | Consumer Care | 13" touch × 3 | Standard carousel. |
| G-AV12a | Videos of Infrastructure/mfg. facilities | WIN | 55" 4K touch | Buttons or touchscreen — panel under rework at WW. |
| H-AV10a | GE | IT Post 2000 | 24" touch | Interactive animated artbook with web-like touch exploration. |
| H-AV10c | Nortel | IT Post 2000 | 24" touch | Interactive animated artbook. Same as GE. |
| H-AV11 | Tandem and Sun Microsystems | IT Post 2000 | 24" touch × 2 | Interactive animated artbook. |
| H-AV12d | Intel | IT Post 2000 | 24" touch | Interactive animated artbook. |
| H-AV17 | Bill Gates | IT Pre 2000 | 24" | Could be sensor-triggered: still frame → sensor → fade → video → still. |
| H-AV23 | IP Patents and Growth | IT Post 2000 | 24" | Looped video with infographics — 12 keyframe animation. |
| F-AV06 | Santoor statistics/growth chart | Consumer Care | 24" touch | 9:16 aspect. 2D/3D HTML5 interactive animation, possibly endless scroll. **Borderline — could be custom if data viz is complex.** |
| F-AV08 | Santoor Interactive infographics/stories | Consumer Care | 24" touch × 3 | Mixed media browser. **Could also fit Media Browser template.** |

---

## APP 4 — MEDIA LOOP / SIGNAGE PLAYER (~14 installations)

**What it does:** Zero interaction. Content plays on loop — could be video (fade to black, pause, repeat), auto-cycling slideshow deck, or ambient audio on directional speakers. Configurable for video-loop mode, slideshow-deck mode, or audio-only mode.

**Config options:**
- `mode`: `video-loop`, `slideshow`, or `audio`
- `fadeType`: fade to black, dissolve, matched first/last frame
- `pauseDuration`: gap between loops (default 5s)
- `slideInterval`: for slideshow mode, time per slide
- `audioOutput`: `screen` or `directional-speaker`

| AV Code | Content | Zone | Screen | Notes |
|---------|---------|------|--------|-------|
| A-AV02 | Reception program screen | Reception | 24" × 3 | Templatized signage updatable from reception desk — greetings, visitor info, journey timelines. Input via PPT-like format. |
| A-AV02a | Reception Desk | Reception | PC Display | Admin/control interface for A-AV02. |
| D-AV04 | Projection on Fabric | Ambition | Projector, 1920×1200 | Endless video loop — photos coming out of box animation. First and last frame matched. |
| D-AV07 | 3× Speakers above Benches | Ambition | No screen | Audio loop on directional shower speakers. Natural garden sounds. Dissolve to mute, 5s pause, repeat. |
| E-AV02 | Voices of key people with flip wall imagery | Factory Experience | No screen | Audio loop on shower speaker, synced with flip wall storyboard. **Exhibit dropped as of 05/12/2028.** |
| E-AV03 | Documentation of Amalner factory logo wall | Factory Experience | 24" | Continuous video loop, no audio. Fade to black, repeat. |
| F-AV13 | Yardley timeline video | Consumer Care | 24" | Continuous video loop. Fade to black, 5s pause, repeat. |
| G-AV12b, G-AV12c | Videos of Infrastructure/mfg. facilities | WIN | 32" × 2 | Continuous video loop, no audio. Fade to black, 5s pause, repeat. |
| H-AV15 | NYSE | IT Post 2000 | 32" | Continuous video loop. Fade to black, 5s pause, repeat. |
| H-AV22c | Wipro Innovation Network | IT Post 2000 | 55" × 6 wall | Perpetual animation created from scratch. Seamless loop, first/last frame match. No audio. |
| J-AV03 | Wipro-Nat Geo Butterfly Effect film | Azim Premji Foundation | 24" | Continuous video loop. Audio on shower speakers. Fade to black, 5s pause, repeat. |
| D-AV01 | Amalner Video × 3 | Ambition | 24" × 3 | Three videos of different durations playing off-sync. Technically three independent video loops. |
| I-AV02 | Spirit of Wipro run videos | Spirit of Wipro | 4 Projectors | Asymmetric playback on fabric, different timeline durations, all looped. **Borderline custom — multi-projector sync.** |
| K-AV05 | Projection mapping with immersive sound | Community & Environment | Projector | Linear video on ~100 sculpted panels. Seamless loop. Multitrack asynchronous soundscape. **Borderline custom — projection mapping.** |

---

## APP 5 — INTERACTIVE MAP / WAYFINDING (~3 installations)

**What it does:** Always-on facility/world map with touch zones. Touch a section → it highlights with animation, shows subsections with time estimates, reveals POI markers. Touch a POI → popup with details (text, images). Touch anywhere else → popup dismisses. "You Are Here" marker for orientation.

**Config options:**
- `mapAsset`: base map artwork file
- `sections`: list of touchable sections with highlight overlays
- `pois`: list of points of interest with detail content
- `youAreHere`: marker position coordinates
- `timeEstimates`: per-section/POI duration estimates

| AV Code | Content | Zone | Screen | Notes |
|---------|---------|------|--------|-------|
| A-AV01 | Navigation Map | Reception | 55" 4K touch | Four section buttons (Origin, Business, Culture, Philanthropy). Touch section → highlights, shows POIs with time estimates. Touch POI → detail popup. |
| D-AV05 | Navigation Map (duplicate) | Ambition | 55" 4K touch | Same content as A-AV01. Touch section → animated pathway for guided access + POI popup. |
| G-AV14 | WIN locations interactive infographic | WIN | 65" touch | World map with WIN business locations. Touch location → animated popup with details. Currently assigned to Carousel but functionally a map app. |

---

## APP 6 — TOUCH MEDIA BROWSER (~10 installations)

**What it does:** A browsable interface for exploring mixed media content — PDFs, photos, videos, text, infographics. Category-based navigation, possibly search/filter. Works with or without audio. Designed to handle varying depth of content. This is the "interface to be developed that allows easy exploration for multiple forms of media" that appears repeatedly in the specs.

**Config options:**
- `categories`: content categories/sections
- `mediaTypes`: which types are present (pdf, photo, video, text)
- `audioEnabled`: whether audio playback is available
- `searchEnabled`: whether search/filter is active
- `layout`: grid, list, or custom

| AV Code | Content | Zone | Screen | Notes |
|---------|---------|------|--------|-------|
| F-AV05 | Brand/product TV Commercials | Consumer Care | 13" touch × 2 | Currently tagged as Monophone but UX says media browser. |
| G-AV01, G-AV02 | Old product brochures, hydraulic cylinders info | WIN | 13" touch × 2 | — |
| H-AV04 | Series 386 articles and brochures | IT Pre 2000 | — | Currently tagged as Audio/Soundscape but UX says media browser. |
| H-AV07b | Pictures from Monterey Bay + Chronicles of Innovation video | IT Pre 2000 | 13" touch × 2 | — |
| H-AV13e | Brochure, CNBC | IT Post 2000 | 13" touch × 2 | May not be required. |
| H-AV14a | Rearticulation of Beliefs | IT Post 2000 | 13" touch | — |
| I-AV01B | Learning, Inclusion and Wellbeing — browsable images/videos/text | Spirit of Wipro | 13" touch × 3 | — |
| K-AV01 | Browsable Infographics, Images, textual content | Community & Environment | 13" touch × 4 | — |
| F-AV08 | Santoor Interactive infographics/stories | Consumer Care | 24" touch × 3 | Could also be Carousel; depends on content depth. |
| F-AV10 | Glucovita & Chandrika | Consumer Care | 13" touch + monophone | Hybrid — open question on whether to keep monophone or go touch-only. |

---

## APP 7 — AR OVERLAY VIEWER (~9 installations, phone-based)

**What it does:** Runs on visitor's personal phone, not museum screens. Scan a physical marker/installation → see overlaid content (3D models, video, text, images) in AR. Two main flavors: (a) scene-aware AR with 3D objects overlaid on physical machines, and (b) illustrated panel → live video morph on phone.

**Config options:**
- `markerType`: image marker, QR code, or spatial anchor
- `contentType`: `3d-model`, `video-overlay`, `text-image`, or `morph` (illustration → live video)
- `orientation`: supports both portrait and landscape

| AV Code | Content | Zone | Notes |
|---------|---------|------|-------|
| F-AV06-AR | Full 3D In-Scene AR | Consumer Care | Santoor zone. 3D AR experience. Work in progress. |
| G-AV07 | Hydraulic parts information | WIN | AR overlaying text/images on physical hydraulic machines — ground and air. |
| G-AV08 | Collaborations and client stories | WIN | Same AR scene with hydraulic machines. |
| G-AV11 | Stories of aerospace components | WIN | Same AR approach. |
| J-AV02 | Foundation/community initiatives | Azim Premji Foundation | Frontlit panels — illustrated version morphs to live video on phone. Vertical → landscape rotation. |
| J-AV05 | Scan from phone for further stories | Azim Premji Foundation | WIP. Possibly interactive touch table alternative. |
| K-AV02 | Further details in Video and Text | Community & Environment | AR overlay on physical installation. |
| K-AV03 | Further details in Video and Text | Community & Environment | Same. |
| K-AV04 | Further details in Video and Text | Community & Environment | Same. |

---

## CUSTOM APPS — Cannot Be Templatized

### CUSTOM 1 — Wipro Timeline (A-AV03)

- **Zone:** Reception / Orientation
- **Screen:** 86" 4K (3840×2160), non-touch
- **What it is:** Animated interactive timeline with business-wise and decade-wise navigation. Custom animated keyframes, transitions between eras, deep navigation structure. An original build — not a slideshow, not a carousel, not a simple scrollable list. This is a purpose-built animated data visualization of Wipro's history with multiple navigation axes.
- **Why it's custom:** The dual navigation model (by business unit AND by decade), combined with custom animation per era, makes this architecturally different from any generic gallery or carousel.

### CUSTOM 2 — Times of India Name Search (H-AV16)

- **Zone:** IT Post 2000
- **Screen:** 13" touch
- **What it is:** Physical TOI centerspread on wall with hundreds/thousands of names. Screen has AI-powered search input — user types a name → AI bot finds it on the physical wall → fluidic animation zooms to the location on screen. Bridges digital search with physical artifact.
- **Why it's custom:** AI-powered search + spatial mapping to a physical object + custom zoom animation. Nothing else in the museum works like this.

### CUSTOM 3 — Wipro Eco-Energy Dandelion Installation (H-AV19b)

- **Zone:** IT Post 2000
- **Screen:** Sensor-based, size TBD
- **What it is:** Two life-size (human-height) digital dandelion shapes that react to people passing by with subtle parallax. They freeze when someone stops in front of them. Sensor-triggered full interaction sequence. Generative reactive art — the dandelions are "living" digital organisms that respond to human presence.
- **Why it's custom:** Generative art with real-time sensor input (proximity/motion), parallax physics, freeze-on-stop behavior. No other installation has this kind of reactive behavior.

### CUSTOM 4 — Butterfly Installation (J-AV04)

- **Zone:** Azim Premji Foundation
- **Screen:** 43" 4K (3840×2160) touch
- **What it is:** Interactive digital butterfly pool. A collection/source from which butterflies emerge and populate the environment. Users touch, browse, and play with the butterflies. The butterflies behave organically — it's a digital ecosystem, not a gallery of butterfly images.
- **Why it's custom:** Generative interactive particle/creature system with touch physics. Completely different interaction model from anything else.

### CUSTOM 5 — Immersive Sound + Light Experience (B-AV01)

- **Zone:** Wipro Experiences
- **Screen:** None (audio + lighting only)
- **What it is:** Multitrack, asynchronous soundscape synchronized with a lighting system. No screens at all. Pure atmospheric experience using directional audio and choreographed lighting.
- **Why it's custom:** The lighting control/sync layer makes this fundamentally different from a simple audio loop. Requires custom DMX/lighting integration alongside audio engine.

---

## BORDERLINE CUSTOM — Heavy Customization of Existing Templates

### BORDERLINE 1 — Timeline of Wipro Computers (H-AV05)

- **Zone:** IT Pre 2000
- **Screen:** Ultra-wide format, scrollable
- **What it is:** Always-on display with horizontal scrollable timeline of Wipro computers. Touch a computer → popup with text/photos/artwork/video (mute) + physical computer specimen lights up via connected hardware. When a second user touches, the display splits into two independent browsing areas. 30s of no touch → reset to single-user mode.
- **Why it's borderline:** The dual-user split-screen mode and the physical-light-sync are unique. But the core timeline + popup pattern is similar to A-AV03. Could share 60-70% of the codebase.

### BORDERLINE 2 — Totem Client Stories (H-AV18)

- **Zone:** IT Post 2000
- **Screen:** 86" ultra-wide (3840×600) × 6 screens
- **What it is:** Always-on artwork across an ultra-wide strip of 6 screens. On touch, the bottom section transitions to a vertical scrollable editorial interface — NYT/Washington Post-style stories with text, pictures, brand-oriented layouts, HTML5 animation and effects.
- **Why it's borderline:** The unique form factor (6-screen ultra-wide), the editorial/magazine layout style, and the artwork-to-content transition make it significantly different from a standard carousel. But the underlying interaction pattern (idle state → touch → browse content → timeout → idle) is familiar.

### BORDERLINE 3 — Multi-Projector Installations (I-AV02 + K-AV05)

- **I-AV02:** Spirit of Wipro run videos (Spirit of Wipro zone). 4 projectors on fabric. Asymmetric playback with different timeline durations, all looped. Projection on fabric with mapped run videos.
- **K-AV05:** Visual narrative projection mapping (Community & Environment). Linear video story projected onto ~100 sculpted panels. Seamless loop. Multitrack asynchronous immersive audio.
- **Why they're borderline:** At their core, these are video loops — but the projection mapping geometry, multi-projector sync, and fabric/sculptural surfaces require custom setup that goes beyond what a standard video loop player handles.

---

## SUMMARY

| App | Type | Installations | % of Total |
|-----|------|:------------:|:----------:|
| 1. Monophone Audio Player | Template | ~26 | 24% |
| 2. Monophone Video+Audio Player | Template | ~24 | 22% |
| 3. Touch Carousel Gallery | Template | ~18 | 17% |
| 4. Media Loop / Signage Player | Template | ~14 | 13% |
| 5. Interactive Map / Wayfinding | Template | 3 | 3% |
| 6. Touch Media Browser | Template | ~10 | 9% |
| 7. AR Overlay Viewer | Template | ~9 | 8% |
| Custom 1-5 | Custom builds | 5 | 5% |
| Borderline 1-3 | Heavy customization | ~5 | — |
| **Total** | | **108** | **100%** |

**Templates 1-4 alone cover 76% of all installations.** Add templates 5-7 and you're at 95%. Only 5 installations truly need custom builds from scratch.
