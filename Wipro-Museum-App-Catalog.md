# Wipro Museum AV Installation — App Catalog & Build Status

108 installations across 12 museum zones, abstracted into **6 reusable templates + 5 custom apps + 3 borderline custom builds**.

> **Legend:**
> - **BUILT** — Template code complete, ready for admin setup and deployment
> - **NOT BUILT** — Template not yet implemented
> - **PARTIAL** — Some functionality exists but incomplete
> - **QUERY** — Open questions that need UX/client decisions before implementation
> - **UNCONFIRMED** — Installation exists in master design but absent from AV brief
> - **NOT APP** — Incorrectly categorized; belongs to a different template

---

## BUILD STATUS SUMMARY

| App | Template Type | Build Status | Installations | Notes |
|-----|---------------|:------------:|:-------------:|-------|
| APP 01 | Monophone Audio | **BUILT** | ~26 | Single + Multi mode. Test simulator included. |
| APP 02 | Monophone Video | **PARTIAL** | ~24 | Basic template exists, needs idle-frame + transition polish. |
| APP 03 | Touch Carousel | **BUILT** | ~18 | Timeline-based slideshow with touch carousel. |
| APP 04 | Media Loop | **BUILT** | ~14 | Video loop with fade/pause support. |
| APP 05 | Interactive Map | **PARTIAL** | 3 | Basic structure, hotspot system needs design work. |
| APP 06 | Media Browser | **PARTIAL** | ~10 | Playlist-based browsing exists, category/search not done. |
| APP 07 | AR Overlay | **NOT BUILT** | ~9 | Phone-based AR — separate project, not part of Lightman. |
| Custom 1-5 | Custom builds | **NOT BUILT** | 5 | Each needs bespoke development. |
| Borderline 1-3 | Heavy custom | **NOT BUILT** | ~5 | Extend existing templates with major additions. |

---

## APP 01 — MONOPHONE AUDIO PLAYER (~26 installations)

**Build Status: BUILT**
- Display template: `app01-monophone-audio` (single) / `app01-monophone-audio-multi` (multi)
- Admin config panel: Complete with searchable content picker, inline upload, silenceGap
- Test simulator: Built-in (triple-click top-right corner to toggle)
- Hardware: ESP32 via MQTT (`monophone:pickup`, `monophone:hangup`, `button:press`)

**What it does:** User picks up physical handset → 1s delay → audio plays. Hangup → audio stops/fades. Multi mode adds physical buttons for story selection with welcome message and silence gap between stories.

### Confirmed Single-Mode Installations (17)

| AV Code | Content | Zone | Status |
|---------|---------|------|--------|
| F-AV01 | AHP Audio Clip — Sunflower Strategy | Consumer Care | BUILT |
| F-AV04 | 4 Anecdotes of Integrity | Consumer Care | BUILT |
| F-AV16 | Sumit Keshan / Founder Stories | Consumer Care | BUILT |
| F-AV18 | Anil Chugh on Food Business | Consumer Care | BUILT |
| G-AV06 | WIN Employees Voices | WIN | BUILT |
| H-AV03 | People's Voices | IT Pre 2000 | BUILT |
| H-AV06 | Ram Agrawal on Wipro Peripherals | IT Pre 2000 | BUILT |
| H-AV07a | Girish Elchuri Story | IT Pre 2000 | BUILT |
| H-AV07c | Victor Jayakar Story | IT Pre 2000 | BUILT |
| H-AV08b | Prakash Mutalik Story | IT Pre 2000 | BUILT |
| H-AV09a | Hari Shetty Story | IT Pre 2000 | BUILT |
| H-AV09b | Revathi Kasturi Story | IT Pre 2000 | BUILT |
| H-AV09c | KR Sanjeev Story | IT Pre 2000 | BUILT |
| H-AV10b | Jack Welch Story | IT Post 2000 | BUILT |
| H-AV10d | Nagamani Murthy | IT Post 2000 | BUILT |
| H-AV12b | Audio Story | IT Post 2000 | BUILT |
| J-AV01 | PSN on Wipro Circles of Responsibility | Azim Premji Foundation | BUILT |

### Confirmed Multi-Mode Installations (2)

| AV Code | Content | Zone | Status | Notes |
|---------|---------|------|--------|-------|
| D-AV03 | People Garden | Ambition | BUILT | Welcome message → buttons → 3s silence gap → welcome repeats |
| H-AV12a | 4 Audio Stories | IT Post 2000 | BUILT | 4 buttons for story selection |

### Query — Mode Undecided (7)

These installations have multiple stories but no confirmed UX decision on whether to use single handsets per story or multi-button selection.

| AV Code | Content | Zone | Current Mode | Query |
|---------|---------|------|:------------:|-------|
| F-AV09 | 2 Audio Stories | Consumer Care | multi | 2 stories — single per handset or 1 handset with 2 buttons? |
| G-AV03 | WIN Employees Voices | WIN | single | Could be multi-button if multiple voice clips |
| G-AV04 | WIN Employees Voices | WIN | single | Same as G-AV03 |
| G-AV10 | WIN Employees Voices | WIN | single | Same as G-AV03 |
| H-AV01 | Audio Stories — People's Voice | IT Pre 2000 | single | Could be multi-button |
| H-AV12c | Audio Stories X 2 | IT Post 2000 | multi | 2 stories — could be multi-button |
| H-AV13a | Audio Stories X 2 | IT Post 2000 | single | Confirmed single in sheet |

### Unconfirmed Installations (2)

| AV Code | Content | Zone | Issue |
|---------|---------|------|-------|
| F-AV24 | Audio Stories | Consumer Care | Present in master design but **absent in AV brief** — may be dropped |
| F-AV25 | Audio Stories | Consumer Care | Present in master design but **absent in AV brief** — may be dropped |

### NOT APP 01 — Misclassified (2)

These were initially considered APP 01 but belong to different templates:

| AV Code | Content | Zone | Actual App | Reason |
|---------|---------|------|------------|--------|
| F-AV02 | The Vanaspati Story | Consumer Care | **APP 02** | Video on 22" CRT with monophone audio — needs video sync template |
| F-AV07 | Santoor TV Commercials | Consumer Care | **APP 02** | Button-triggered video selection on 8 screens — video+button template |

---

## APP 02 — MONOPHONE VIDEO+AUDIO PLAYER (~24 installations)

**Build Status: PARTIAL**
- Display template: `app02-monophone-video` — basic video sync exists
- Missing: Idle frame poster, fade-through transitions, button-selection variant, background loop support
- Admin config: Basic fields only (videoUrl, controllerId)

**What it does:** Screen shows poster/artwork as idle. Handset pickup → delay → fade transition → video plays with audio in handset. Hangup → video stops → dissolve to black → return to poster.

### All Installations

| AV Code | Content | Zone | Screen | Status | Notes |
|---------|---------|------|--------|--------|-------|
| B-AV02 | Chairman's Welcome Note | Wipro Experiences | 24" | PARTIAL | First frame still with text. Fade-through-color transition. |
| F-AV02 | The Vanaspati Story | Consumer Care | 22" CRT 4:3 | PARTIAL | **QUERY:** Pickup-triggered or always-looping video? |
| F-AV07 | Santoor TV Commercials | Consumer Care | 13" x8 | NOT BUILT | Button-based video selection. Hard-wired buttons. |
| F-AV07.1 | Vineet Agarwal on Unza Santoor | Consumer Care | 24" | PARTIAL | Standard poster→video→poster. |
| F-AV10 | Glucovita & Chandrika | Consumer Care | 13" touch | QUERY | **QUERY:** Convert to touch-only? Currently touch+monophone. |
| F-AV11 | Vineet Agarwal on Unza | Consumer Care | 24" | PARTIAL | Standard flow. |
| F-AV12 | Spirit of Wipro-Unza Video | Consumer Care | 13" touch | PARTIAL | Standard flow. |
| F-AV15 | Vineet Agarwal on Unza | Consumer Care | 24" | PARTIAL | Standard flow. |
| F-AV19 | Vineet Agarwal on Unza | Consumer Care | 13" | PARTIAL | Standard flow. |
| G-AV14a | Pratik Kumar — Head WIN Business | WIN | 13" | PARTIAL | Standard flow. |
| H-AV02 | Making of the First Computer | IT Pre 2000 | 13" x2 | PARTIAL | Standard flow. |
| H-AV08a | Instaplan Story | IT Pre 2000 | 24" touch | PARTIAL | Standard flow. |
| H-AV13b | CMM | IT Post 2000 | 13" touch | PARTIAL | Standard flow. |
| H-AV13d | Six Sigma | IT Post 2000 | 13" | PARTIAL | Standard flow. |
| H-AV14b | From Bombay to Bangalore | IT Post 2000 | 24" | PARTIAL | Standard flow. |
| H-AV19a | Engineering Momentum | IT Post 2000 | 55" 5K | PARTIAL | Highest resolution in museum. |
| H-AV19c | Wipro Ventures | IT Post 2000 | — | NOT BUILT | **Complex:** Split-screen + background video loops. |
| H-AV20a/b | Early Bets on Design | IT Post 2000 | 55" x4 wall | NOT BUILT | Background loop + foreground monophone stories. |
| H-AV20c/d | Big Bets & Strategic Investments | IT Post 2000 | 55" x6 wall | NOT BUILT | Background loop + foreground poster→video→poster. |
| H-AV21a/b | Brand and Identity | IT Post 2000 | 55" x6 wall | NOT BUILT | **Complex:** Background loop + choreographed sync + touch table. |
| H-AV22a | Reinvention Intro | IT Post 2000 | 24" | PARTIAL | Standard flow. |
| H-AV22b | Bold Bets on AI | IT Post 2000 | 24" | PARTIAL | Standard flow. |
| I-AV01A | Rishad Premji's Video | Spirit of Wipro | 24" | PARTIAL | Standard flow. Content TBD. |

### Open Queries
1. **F-AV02:** Pickup-triggered video or always-looping with optional handset audio?
2. **F-AV10:** Keep monophone or convert to touch-only?
3. **H-AV19c:** Split-screen interface needs custom design
4. **H-AV20/21:** Multi-screen wall installations need sync architecture

---

## APP 03 — TOUCH CAROUSEL GALLERY (~18 installations)

**Build Status: BUILT**
- Display template: `app03-touch-carousel`
- Admin config: Timeline builder with drag-reorder, per-slide duration/transition
- Features: Auto-play slideshow, touch to pause, bottom carousel for navigation, inactivity timeout

| AV Code | Content | Zone | Screen | Status | Notes |
|---------|---------|------|--------|--------|-------|
| C-AV01 | MHHP's Role in National Building | Prologue | Projector 1920x1200 | BUILT | Timed animated scroll. |
| C-AV02 | MHHP's Role in National Building | Prologue | 13" touch | BUILT | Standard carousel. |
| C-AV03 | Dr. Gulbanoo Premji | Prologue | 13" touch | BUILT | Standard carousel. |
| D-AV02 | Digitized artefacts/speeches | Ambition | 13" touch | BUILT | Continuous scroll. 30s → dissolve to first frame. |
| D-AV06 | Bamboo Quotes | Ambition | 13" touch | BUILT | Scrollable quotes. |
| F-AV03 | PS PAI Images | Consumer Care | 13" touch | BUILT | 10-15s dissolve slideshow. |
| F-AV14 | LD Waxson images | Consumer Care | 13" touch | BUILT | Standard carousel. |
| F-AV18A | Nirapara Photos/videos | Consumer Care | 13" touch | BUILT | Standard carousel. |
| F-AV20/21/23 | Lighting/furniture products | Consumer Care | 13" touch x3 | BUILT | Standard carousel. |
| G-AV12a | Infrastructure/mfg. facility videos | WIN | 55" 4K touch | QUERY | **QUERY:** Buttons or touchscreen? Panel under rework. |
| H-AV10a | GE | IT Post 2000 | 24" touch | QUERY | **Interactive artbook** — may need custom component. |
| H-AV10c | Nortel | IT Post 2000 | 24" touch | QUERY | Same as H-AV10a. |
| H-AV11 | Tandem and Sun Microsystems | IT Post 2000 | 24" touch x2 | QUERY | Same interactive artbook style. |
| H-AV12d | Intel | IT Post 2000 | 24" touch | QUERY | Same interactive artbook style. |
| H-AV17 | Bill Gates | IT Pre 2000 | 24" | QUERY | **QUERY:** Sensor-triggered? Still→sensor→fade→video→still. |
| H-AV23 | IP Patents and Growth | IT Post 2000 | 24" | BUILT | Looped video with infographics. |
| F-AV06 | Santoor statistics/growth | Consumer Care | 24" touch 9:16 | QUERY | **BORDERLINE:** 2D/3D HTML5 interactive. May need custom. |
| F-AV08 | Santoor Interactive stories | Consumer Care | 24" touch x3 | QUERY | Could also fit Media Browser. |

### Open Queries
1. **H-AV10a/c, H-AV11, H-AV12d:** "Interactive animated artbook" — standard carousel or needs custom web-like touch exploration?
2. **H-AV17:** Sensor-triggered or always visible?
3. **G-AV12a:** Buttons or touchscreen? Panel under rework at WW.
4. **F-AV06:** Complex 2D/3D data viz — carousel or custom?
5. **F-AV08:** Carousel or Media Browser?

---

## APP 04 — MEDIA LOOP / SIGNAGE PLAYER (~14 installations)

**Build Status: BUILT**
- Display template: `app04-media-loop`
- Admin config: Video URL, muted, volume, fit, schedule
- Features: Continuous video loop, fade to black, configurable pause between loops

| AV Code | Content | Zone | Screen | Status | Notes |
|---------|---------|------|--------|--------|-------|
| A-AV02 | Reception program screen | Reception | 24" x3 | QUERY | **QUERY:** Templatized signage (PPT-like input). Needs admin CMS. |
| A-AV02a | Reception Desk | Reception | PC Display | NOT BUILT | Admin/control interface for A-AV02. |
| D-AV04 | Projection on Fabric | Ambition | Projector 1920x1200 | BUILT | Endless video loop. First/last frame matched. |
| D-AV07 | 3x Speakers above Benches | Ambition | No screen | QUERY | **Audio-only loop.** Directional shower speakers. Needs audio-loop mode. |
| E-AV02 | Voices with flip wall | Factory Experience | No screen | DROPPED | **Exhibit dropped as of 05/12/2028.** |
| E-AV03 | Amalner factory logo wall | Factory Experience | 24" | BUILT | Continuous video loop, no audio. |
| F-AV13 | Yardley timeline video | Consumer Care | 24" | BUILT | Video loop. Fade to black, 5s pause. |
| G-AV12b/c | Infrastructure/mfg. videos | WIN | 32" x2 | BUILT | Video loop, no audio. |
| H-AV15 | NYSE | IT Post 2000 | 32" | BUILT | Video loop. |
| H-AV22c | Wipro Innovation Network | IT Post 2000 | 55" x6 wall | QUERY | **Perpetual animation** from scratch. Seamless loop. May need custom. |
| J-AV03 | Wipro-Nat Geo Butterfly Effect | Azim Premji Foundation | 24" | BUILT | Video loop + shower speaker audio. |
| D-AV01 | Amalner Video x3 | Ambition | 24" x3 | BUILT | Three independent video loops, different durations. |
| I-AV02 | Spirit of Wipro run videos | Spirit of Wipro | 4 Projectors | BORDERLINE | **Multi-projector sync.** Asymmetric playback on fabric. |
| K-AV05 | Projection mapping + sound | Community & Environment | Projector | BORDERLINE | **Projection mapping** on 100 sculpted panels + multitrack audio. |

### Open Queries
1. **A-AV02/A-AV02a:** Reception signage needs CMS-like admin input (PPT format). Standard loop or custom?
2. **D-AV07:** Audio-only loop mode not yet implemented in template.
3. **H-AV22c:** Custom perpetual animation — can it be a standard video loop?

---

## APP 05 — INTERACTIVE MAP / WAYFINDING (3 installations)

**Build Status: PARTIAL**
- Display template: `app05-interactive-map`
- Admin config: Basic map image + hotspot list
- Missing: Section highlight animations, POI popup system, "You Are Here" marker, time estimates

| AV Code | Content | Zone | Screen | Status | Notes |
|---------|---------|------|--------|--------|-------|
| A-AV01 | Navigation Map | Reception | 55" 4K touch | PARTIAL | 4 sections. Touch→highlights→POIs→time estimates→detail popup. |
| D-AV05 | Navigation Map (duplicate) | Ambition | 55" 4K touch | PARTIAL | Same as A-AV01 content. Animated pathway for guided access. |
| G-AV14 | WIN locations infographic | WIN | 65" touch | PARTIAL | World map with WIN business locations. Touch→animated popup. |

---

## APP 06 — TOUCH MEDIA BROWSER (~10 installations)

**Build Status: PARTIAL**
- Display template: `app06-media-browser`
- Admin config: Content selection via playlist
- Missing: Category navigation, search/filter, PDF viewer, mixed-media layout

| AV Code | Content | Zone | Screen | Status | Notes |
|---------|---------|------|--------|--------|-------|
| F-AV05 | Brand/product TV Commercials | Consumer Care | 13" touch x2 | PARTIAL | Tagged as Monophone but UX says media browser. |
| G-AV01/02 | Old brochures, hydraulic info | WIN | 13" touch x2 | PARTIAL | — |
| H-AV04 | Series 386 articles/brochures | IT Pre 2000 | — | PARTIAL | Tagged as Audio but UX says media browser. |
| H-AV07b | Monterey Bay + Chronicles video | IT Pre 2000 | 13" touch x2 | PARTIAL | — |
| H-AV13e | Brochure, CNBC | IT Post 2000 | 13" touch x2 | QUERY | **May not be required.** |
| H-AV14a | Rearticulation of Beliefs | IT Post 2000 | 13" touch | PARTIAL | — |
| I-AV01B | Learning, Inclusion, Wellbeing | Spirit of Wipro | 13" touch x3 | PARTIAL | Browsable images/videos/text. |
| K-AV01 | Infographics, Images, Text | Community & Environment | 13" touch x4 | PARTIAL | — |
| F-AV08 | Santoor Interactive stories | Consumer Care | 24" touch x3 | QUERY | Could also be Carousel. |
| F-AV10 | Glucovita & Chandrika | Consumer Care | 13" touch + mono | QUERY | **Hybrid** — touch-only or keep monophone? |

---

## APP 07 — AR OVERLAY VIEWER (~9 installations)

**Build Status: NOT BUILT**
- Runs on visitor's personal phone, not museum screens
- Separate project from Lightman — needs its own mobile app
- Not part of this codebase

| AV Code | Content | Zone | Notes |
|---------|---------|------|-------|
| F-AV06-AR | Full 3D In-Scene AR | Consumer Care | WIP. Santoor zone. |
| G-AV07 | Hydraulic parts info | WIN | AR overlaying on physical machines. |
| G-AV08 | Collaborations/client stories | WIN | Same AR scene. |
| G-AV11 | Aerospace components stories | WIN | Same AR approach. |
| J-AV02 | Foundation/community initiatives | Azim Premji Foundation | Illustration morphs to live video on phone. |
| J-AV05 | Scan for further stories | Azim Premji Foundation | WIP. Possibly interactive touch table. |
| K-AV02 | Further details Video/Text | Community & Environment | AR overlay on physical installation. |
| K-AV03 | Further details Video/Text | Community & Environment | Same. |
| K-AV04 | Further details Video/Text | Community & Environment | Same. |

---

## CUSTOM APPS — Cannot Be Templatized (NOT BUILT)

| # | AV Code | Name | Zone | Screen | Why Custom |
|---|---------|------|------|--------|------------|
| 1 | A-AV03 | Wipro Timeline | Reception | 86" 4K | Dual-axis navigation (business unit + decade) with custom animated keyframes per era. |
| 2 | H-AV16 | Times of India Name Search | IT Post 2000 | 13" touch | AI-powered search → spatial mapping to physical wall → custom zoom animation. |
| 3 | H-AV19b | Eco-Energy Dandelion | IT Post 2000 | Sensor-based | Generative reactive art. Life-size digital dandelions respond to human proximity with parallax. |
| 4 | J-AV04 | Butterfly Installation | Azim Premji Foundation | 43" 4K touch | Interactive digital butterfly ecosystem. Generative particle system with touch physics. |
| 5 | B-AV01 | Immersive Sound + Light | Wipro Experiences | None | Multitrack audio + DMX lighting choreography. No screens. |

---

## BORDERLINE CUSTOM — Heavy Customization Required (NOT BUILT)

| # | AV Code | Name | Zone | Screen | Base Template | Custom Work Needed |
|---|---------|------|------|--------|---------------|--------------------|
| 1 | H-AV05 | Timeline of Wipro Computers | IT Pre 2000 | Ultra-wide | Touch Carousel | Dual-user split-screen + physical light sync via hardware |
| 2 | H-AV18 | Totem Client Stories | IT Post 2000 | 86" ultra-wide x6 | Media Browser | 6-screen ultra-wide + editorial magazine layout + artwork→content transition |
| 3 | I-AV02 + K-AV05 | Multi-Projector Installations | Various | Projectors | Media Loop | Projection mapping geometry + multi-projector sync |

---

## ALL OPEN QUERIES (Pending Client/UX Decisions)

| # | AV Code | App | Question |
|---|---------|-----|----------|
| 1 | F-AV09 | APP 01 | 2 audio stories — single per handset or 1 handset with 2 buttons? |
| 2 | G-AV03/04/10 | APP 01 | WIN voices — single or multi-button? |
| 3 | H-AV01 | APP 01 | People's Voice — single or multi-button? |
| 4 | H-AV12c | APP 01 | 2 stories — single or multi-button? |
| 5 | F-AV02 | APP 02 | Pickup-triggered video or always-looping? |
| 6 | F-AV10 | APP 02/06 | Keep monophone or convert to touch-only? |
| 7 | H-AV10a/c, H-AV11, H-AV12d | APP 03 | Interactive artbook — carousel or custom? |
| 8 | H-AV17 | APP 03 | Sensor-triggered or always visible? |
| 9 | G-AV12a | APP 03 | Buttons or touchscreen? |
| 10 | F-AV06 | APP 03 | Complex data viz — carousel or custom build? |
| 11 | F-AV08 | APP 03/06 | Carousel or Media Browser? |
| 12 | A-AV02 | APP 04 | Reception signage — standard loop or CMS-driven? |
| 13 | D-AV07 | APP 04 | Audio-only loop — needs audio mode in template. |
| 14 | H-AV22c | APP 04 | Custom perpetual animation — standard loop viable? |
| 15 | H-AV13e | APP 06 | May not be required — confirm with client. |
| 16 | F-AV24/25 | APP 01 | UNCONFIRMED — present in master design but absent in AV brief. |

---

## OVERALL NUMBERS

| Category | Count | % |
|----------|:-----:|:---:|
| BUILT (template ready, admin setup needed) | ~45 | 42% |
| PARTIAL (template exists, features incomplete) | ~30 | 28% |
| NOT BUILT (no template yet) | ~24 | 22% |
| QUERY (needs UX/client decision) | ~16 | — |
| UNCONFIRMED (may be dropped) | 2 | — |
| DROPPED | 1 | — |
| **Total Installations** | **~108** | **100%** |

**Templates 1-4 cover 76% of all installations.** APP 01 (Monophone Audio) is fully built and ready for deployment across all 26 installations.
