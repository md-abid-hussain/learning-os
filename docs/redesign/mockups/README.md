# Mockups for every screen

These are the approved design's artboards: 17 approved on Nov 28, plus 29 drawn the same day for every screen that had none. Build each screen to its artboard: spacing, sizes, wording and states. The spec they follow is [design-approved.md](../design-approved.md).

The files are in the design canvas format.
- **Markup:** the top of each file, with Sidebar and TopBar imported by name.
- **Content and tokens:** the `renderVals()` block at the bottom holds the text and data.
- **Dark:** every artboard takes a `dark` prop, which swaps the `L` token set for `D`.
- **Layout:** `canvas.json` places them on the canvas.

The owner views the same artboards on the design canvas.

## Who builds what

| Artboard | Screen | Owner | Linear |
|---|---|---|---|
| Main, Sidebar, TopBar, TabletDrawer | Foundations, shell, drawer | coordinator | MD-500 (done) |
| Home, HomeDark, HomeTablet | Home | coordinator | MD-500 (done) |
| Welcome | First visit | coordinator | MD-509 |
| RoutePopover, RouteDetails | Where answers run, and its sheet | coordinator | MD-509 |
| Library, Tutor, TutorDark | Library, Tutor | study-agent | MD-501 |
| AskAnything, AskAbout, AddSource | Ask anything dialog, Ask about this, Add source | study-agent | MD-501 |
| Course, CourseDark, CourseTablet | Course page, with the Jobs popover open | builder-ux | MD-502 |
| Learn | Lesson | builder-ux | MD-502 |
| StudyToday, UnitHome, Practice, Cards | Today's plan, unit home, practice, cards | builder-ux | MD-502 |
| ConceptMap, Progress, Listen, TeachBack | Map, progress, listen, teach it back | builder-ux | MD-502 |
| Courses, NewCourse | Courses with the shared catalog, New course | course-catalog | MD-503 |
| Notes, Lab, Settings, DeviceCloud | Notes, Lab, Settings, Device and cloud | fixes-voice-notes | MD-508 |
| Snap, Classroom, TestBuilder, TestReview | Snap & Solve, Classroom, New test, Marks to confirm | fixes-voice-notes | MD-508 |
| TestTake, JoinClass, SignIn, Audio, Capture, NotFound | Test, Join, Sign in, Audio, Captured page, Not found | fixes-voice-notes | MD-508 |
| Tour, TourSteps | Onboarding tour | fixes-voice-notes | MD-504 (done) |

## Rules every screen follows

- **Widths:** walk at 1440, 1100, 1024, 900 and 768 px, in light and dark.
  - The sidebar becomes a drawer below 1100 px.
  - Rows wrap instead of squeezing.
- **Colour:**
  - Teal only for "on this device", indigo only for cloud.
  - Green and amber only for status.
  - Every selected state is ink and grey.
- **Wording:** no uppercase eyebrow lines; chips and meta lines use commas, never middle dots.
- **Motion:** no entrance animations.
- **Text:** shown text is rendered (Markdown reading style for long text), never raw.
- **Tracked claims:** sentences that carry one stay word for word. Check product wording with `claimkeeper:claims`.
