# Installation to App Template Mapping

This document maps each Wipro Museum installation (from the AV Brief) to the correct app template and documents which config fields are needed.

---

## APP01 — Monophone Audio

**Pattern:** Monophone pickup → delay → audio plays → hangup stops audio

### Single Mode (one handset = one audio story)
| AV Code | Installation | Key Config Notes |
|---------|-------------|-----------------|
| F-AV01 | AHP audio clip (Sunflower) | `delay: 1`, monophone only |
| F-AV04 | 4 Audio stories (anecdotes of integrity) | `delay: 1`, monophone only |
| F-AV16 | Audio stories (Sumit Keshan) | `delay: 1` |
| F-AV18 | Anil Chugh food business | `delay: 1` |
| G-AV06 | WIN employees Voices (single) | `delay: 1` |
| H-AV03 | People's Voices | `delay: 1` |
| H-AV06 | Ram Agrawal on Wipro Peripherals | `delay: 1` |
| H-AV07a | Girish Elchuri Storthaty | `delay: 1` |
| H-AV07c | Victor Jayakaran Story | `delay: 1` |
| H-AV08b | Prakash Mutalik Story | `delay: 1` |
| H-AV09a/b/c | Hari Shetty / Revathi Kasturi / KR Sanjeev | 3 monophones, single PC |
| H-AV10b | Jack Welch | `delay: 1` |
| H-AV10d | Nagamani Murthy | `delay: 1` |
| H-AV13a | Audio Stories x2 | `delay: 1` |
| H-AV13c | Audio Stories x2 (CMM/Six Sigma) | `delay: 1` |
| J-AV01 | PSN on Wipro circles of responsibility | `delay: 1` |

### Multi-Button Mode (physical buttons select stories)
| AV Code | Installation | Key Config Notes |
|---------|-------------|-----------------|
| D-AV03 | People Garden | 6-8 arcade buttons, `silenceGap: 3`, welcome message |
| F-AV09 | 2 audio stories (Glucovita/Chandrika) | 2 buttons, UX Option 2/3 |
| G-AV03/04 | WIN employees Voices | buttons + monophone |
| G-AV10 | WIN employees Voices | buttons + monophone |
| H-AV01 | Audio Stories (People's Voice) | buttons + monophone |
| H-AV12a | 4 Audio Stories (US map) | 4 buttons, monophone |
| H-AV12b | Audio Story (Europe map) | buttons + monophone |
| H-AV12c | Audio Stories x2 (Japan map) | buttons + monophone |

### Special: Directional Speaker Audio (no monophone)
| AV Code | Installation | Key Config Notes |
|---------|-------------|-----------------|
| DAV07 | 3 Speakers above Benches | `audioOutput: 'directional-speaker'`, loop garden sounds |

---

## APP02 — Monophone Video

**Pattern:** Idle image/video → trigger (monophone/sensor/touch) → video plays → dissolve to black → return to idle

| AV Code | Installation | Key Config Notes |
|---------|-------------|-----------------|
| B-AV02 | Chairman's Welcome Note | `idleType: 'image'`, `titleText`, sensor trigger, `resetDelay`, `transition: 'fade-color'` |
| F-AV02 | The Vanaspati Story | CRT 4:3 display, `idleType: 'image'`, monophone, `audioOutput: 'monophone'` |
| F-AV07.1 | Vineet Agarwal on Santoor | Same as F-AV02 pattern |
| F-AV11 | Vineet Agarwal on Unza | Same as F-AV02 pattern |
| F-AV12 | Spirit of Wipro-Unza | Same as F-AV02 pattern |
| F-AV15 | Vineet Agarwal (3rd) | Same as F-AV02 pattern |
| F-AV19 | Kumar Chander video | Same as F-AV02 pattern |
| G-AV14a | Pratik Kumar - Head Win | Same as F-AV02 pattern |
| H-AV02 | Making of First Computer | Animated explainer, `audioOutput: 'monophone'` |
| H-AV08a | Instaplan Story | `idleType: 'video'` (can loop as default), monophone |
| H-AV13b | CMM | No touchscreen, monophone, `idleType: 'video'` option |
| H-AV13d | Six Sigma | No touchscreen, monophone, `idleType: 'video'` option |
| H-AV14b | From Bombay to Bangalore | Single video, monophone |
| H-AV19a | Engineering Momentum | monophone |
| H-AV20c/d | Big Bets & Strategic Investments | BG video loop + monophone video (4 screens) |
| H-AV22a | Reinvention Intro | monophone, no touchscreen |
| H-AV22b | Bold bets on AI | monophone, no touchscreen |
| H-AV84 | Bill Gates | sensor OR touch, `titleText`, `audioOutput: 'directional-speaker'` option |
| I-AV01A | Rishad Premji Culture Video | monophone |

---

## APP03 — Touch Carousel

**Pattern:** Looped slideshow → touch pause → carousel from bottom → browse → auto-resume after inactivity

| AV Code | Installation | Key Config Notes |
|---------|-------------|-----------------|
| C-AV02 | MHHP's Role (photos) | Photo slideshow, `showCaptions: true`, needs captions from Wipro |
| C-AV03 | Dr. Gulbanoo Premji | `displayMode: 'document-viewer'`, 2 vertical documents (1-page + 5-page), horizontal swipe changes doc, vertical swipe scrolls pages |
| F-AV03 | PS Pai Images | Photo slideshow, needs captions |
| F-AV14 | LD Waxson images | Photo slideshow |
| F-AV18A | Nirapara Photos/Videos | Mixed media, `audioOutput: 'monophone'` (monophone added) |
| F-AV20/21/23 | Lighting/furniture products | Photo + video slideshow |
| F-AV34 | LD Waxson images | Photo slideshow |

---


## APP04 — Media Loop

**Pattern:** Continuous video/audio loop, fade to black, optional pause, repeat

| AV Code | Installation | Key Config Notes |
|---------|-------------|-----------------|
| D-AV04 | Projection on Fabric | Endless loop, first/last frame matched, `fadeType: 'matched-frame'` |
| D-AV10 | Amalner Video x3 | 3 videos different durations played off-sync (multi-screen) |
| E-AV03 | WIVP Amalner factory logo wall | `muted: true`, simple loop |
| F-AV13 | Yardley timeline video | Loop, `muted` TBD |
| G-AV12b/c | WIN Infrastructure videos | `muted: true`, loop |
| H-AV15 | NYSE | Loop, `audioOutput: 'directional-speaker'` |
| H-AV22c | Wipro Innovation Network | Perpetual animation, `muted: true`, loop |
| H-AV23 | IP Patents Growth | Infographic animation loop |
| I-AV02 | Spirit of Wipro run videos | 4 projectors, asymmetric playback, `muted: true` |
| J-AV03 | Wipro Nat-Geo Butterfly film | Loop, `audioOutput: 'directional-speaker'` (shower speakers) |

---

## APP05 — Interactive Map

**Pattern:** Always-on map with touchable sections/POIs, popup details

| AV Code | Installation | Key Config Notes |
|---------|-------------|-----------------|
| A-AV01 | Navigation Map (Reception) | 4 sections (Origin/Business/Culture/Philanthropy), POIs, time estimates, `showYouAreHere: true` |
| D-AV05 | Navigation Map (Ambition) | Same as A-AV01, different location |
| G-AV14 | WIN Interactive Infographic | World map, WIN locations, subtle animation, popup on touch |

---

## APP06 — Media Browser

**Pattern:** Unified interface for browsing PDFs, photos, videos

| AV Code | Installation | Key Config Notes |
|---------|-------------|-----------------|
| F-AV05 | Brand/Product TV Commercials | PDFs + Photos + Videos, `pdfEnabled: true`, `videoEnabled: true` |
| F-AV08 | Santoor Interactive infographics | Same as F-AV05 |
| F-AV10 | Glucovita & Chandrika | `audioOutput: 'monophone'`, touchscreen with monophone |
| G-AV01/02 | Old product brochures | PDFs + Photos + Videos |
| H-AV04 | Series 386 articles | PDFs + Photos |
| H-AV07b | Monterey Bay + Chronicles | Photos + Videos |
| H-AV13e | Brochure, CNBC | PDFs, brochure browsing |
| H-AV14a | Rearticulation of Beliefs | Mixed media |
| I-AV01B | Learning, Inclusion, Wellbeing | Literature + images, no audio |
| K-AV01 | Azim Premji Foundation | Mixed media browsing |

---

## Shared Templates

### Touch Scroll
| AV Code | Installation | Key Config Notes |
|---------|-------------|-----------------|
| D-AV02 | Digitized copies of speeches | Vertical scroll, `inactivityTimeout: 30` |
| D-AV06 | Bamboo Quotes | Scrollable quotes list |

### Proximity Trigger
| AV Code | Installation | Key Config Notes |
|---------|-------------|-----------------|
| B-AV01 | Immersive Sound + Light | Sensor proximity, DALI lighting control |

### Multi-Screen
| AV Code | Installation | Key Config Notes |
|---------|-------------|-----------------|
| D-AV10 | Amalner Video x3 | 3 screens, off-sync playback |

---

## Not Yet Covered (Custom/Special Installations)

These require custom development beyond the standard templates:

| AV Code | Installation | Type |
|---------|-------------|------|
| A-AV01 | Navigation Map | Complex interactive (partially covered by APP05) |
| ~~A-AV02/02a~~ | ~~Reception Program Screen~~ | **COVERED** — see CUSTOM 06 below |
| A-AV03 | Wipro Timeline | Custom animation (dandelion/wheel) |
| F-AV06 | Santoor statistics/growth | HTML5 interactive scroll |
| F-AV06-AR | Santoor AR | AR application |
| F-AV07 | Santoor TV Commercials | Button-based video selection |
| G-AV07/08/11 | AR Applications | AR experiences |
| G-AV12a | Videos with button table | Button/touchscreen hybrid |
| H-AV05 | Wipro Computers Timeline | Dual-user split timeline + lighting |
| H-AV10a/c/d/11 | Interactive Artbooks (GE/Nortel/Intel/Tandem) | Web-like browsable content |
| H-AV16 | Times of India Search | AI-powered OCR search |
| H-AV18 | Totem Client Stories (x6) | Parallax scrollable stories |
| H-AV19b | Wipro Eco-Energy Dandelions | Sensor + touch interactive |
| H-AV19c | Wipro Ventures | Split-screen BG + foreground selection |
| H-AV20a/b | Early Bets on Design | 4-screen button + monophone |
| H-AV21a/b | Brand and Identity | BG video + carousel + monophone |
| J-AV02/05 | AR Scan from phone | QR/AR phone experience |
| J-AV04 | Butterfly Installation | Gesture-based interactive |
| K-AV02/03/04 | Foundation AR | AR applications |
| K-AV05 | Foundation Projection Mapping | Immersive projection |
