---
status: accepted
date: 2026-12-12
decision-makers: hawkeyexl
---

# One-column Recorder window, with an element panel and an action picker

## Context and Problem Statement

The Recorder window (ADR 01270) has two tabs. **Steps** hosts `<dd-test-editor>`, and
**Inspect** is the inspector. Using it shows these problems:

- Picking an element and seeing the test happen on different tabs, so a person switches back and
  forth for every step they add by hand.
- An `annotate` step's annotations show as a JSON box, so changing an outline into a callout
  or a blur means editing JSON.
- After a pick, **Inspect** lists 19 actions and their variants in one column, about 1,700 px tall,
  disabled ones included. **Add this step** sits below them, off screen.
- Locators show as raw JSON, such as `{"elementTestId":"add-to-cart"}`.
- Step rows have no number and no sign of how each step finds its element. Each carries move up,
  move down, and delete buttons. The test's description is labeled with its raw key, `description`.
- The step still recording shows as faint text under the list, apart from the steps.
- **Add a step** is a list of every action key, with no grouping or explanation.

The canvas "Recorder window redesign" holds today's window and the proposal this ADR adopts.

## Decision Drivers

- The steps stay in view while a person picks an element and chooses what to do with it.
- The common choices take one click. Every action stays reachable, in at most two.
- Words, not JSON, for locators and actions. The JSON stays one click away.
- The step editor in `doc-detective-common` stays one component for the Recorder, the extension
  panel, and Doc Detective Online.

## Considered Options

1. Keep the tabs, and shorten the Inspect tab.
2. Split the window: steps on the left, the inspector on the right.
3. One column: the steps, with an element panel and an action picker that slide up over them.

## Decision Outcome

Chosen option: **3, one column**. The Recorder window is about 500 px wide beside Chrome, too
narrow to split. Panels keep the steps visible behind them and close back to the list.

### The window

From top to bottom:

- **Header.** A red dot and **Recording**, or a grey dot and **Paused** while a step runs. Under
  it, the page's host, such as `shop.example.com`, or the app's name. Then **Pick element** and
  **Save test**. **Pick element** stays pressed while a pick is waiting. Escape cancels it.
- **Description.** The test's `description`, labeled **Description**, with the placeholder
  "What this test checks".
- **Steps.** `<dd-test-editor>`, below.
- **The step being recorded**, as the list's last row: a dashed outline, a red dot, the step's
  summary, and the line "Recording. It lands when you take your next action." It replaces the
  "In progress: …" line.
- **Footer.** The step count, such as "6 steps", and the variables the test uses, such as
  "Variables: `$PASSWORD`". Then a tip, "Click and type in Chrome to add steps.", or for an app,
  "Use the app to add steps." Errors show here in place of the tip, as the status line does today.

The **Steps** and **Inspect** tabs go away.

### Step rows, in `<dd-test-editor>`

- Each row shows its number, its summary (`describeStep()`), and a second line naming how the
  step finds its element, such as "By test ID `submit-login` · Recommended". A dot before it
  takes the rating's color. A step with no element shows its target instead, such as the URL of a
  `goTo`.
- `doc-detective-common` exports `rateLocator(locator)`, which returns `{ kind, rating }` from the
  rating table in ADR 01270, without match counts. "By CSS" is the kind for `selector`.
- One **⋯** button per row opens a menu: **Move up**, **Move down**, **Duplicate**, **Delete**.
  It replaces the three buttons. Clicking the row opens the step, as today.
- An empty test shows "No steps yet. Click and type in Chrome, or add a step." In the editor
  outside the Recorder, it shows "No steps yet."

### The action picker, `<dd-action-picker>`

The picker is its own element, `<dd-action-picker>`, exported from `doc-detective-common/editor`
beside `<dd-test-editor>`. The editor opens it for **+ Add a step**. The Recorder's element
panel opens it for **More actions…**. Both look and work the same.

**+ Add a step** opens it over the steps:

- **Search**, with the placeholder "Search 27 actions, like click, screenshot, or http". Typing
  filters every action by name, key, and description. With no match: "No action matches. Try
  another word, like click, check, or wait."
- **Categories** on the left, each with its count. Selecting one lists its actions on the right.

  | Category | Actions |
  |---|---|
  | Suggested | Check it's on the page (`find`), Screenshot it (`screenshot`), Click (`click`), Wait (`wait`) |
  | Elements | Check it's on the page (`find`), Click (`click`), Type (`type`), Drag and drop (`dragAndDrop`), Upload a file (`upload`), Swipe (`swipe`) |
  | Page | Go to a page (`goTo`), Check a link (`checkLink`), Wait (`wait`) |
  | Screenshots and video | Screenshot (`screenshot`), Annotate (`annotate`), Start a video (`record`), Stop the video (`stopRecord`) |
  | Code and APIs | Run a command (`runShell`), Run code (`runCode`), Run a script in the page (`runBrowserScript`), Send an HTTP request (`httpRequest`), Mock a request (`mockRequest`), Check a file (`checkFile`) |
  | Session and data | Save sign-in state (`saveState`), Load sign-in state (`loadState`), Save a cookie (`saveCookie`), Load a cookie (`loadCookie`), Load variables (`loadVariables`), Include steps (`includeSteps`) |
  | Apps and windows | Open an app or browser (`startSurface`), Close it (`closeSurface`) |

- Each action shows its name, its step key, and one line on what it does. An action that needs an
  element adds "You pick the element next".
- The footer names the choice and holds one button. For an element action with the `pick`
  attribute set, it's **Pick element**: the editor adds the step and fires `pickrequest` for its
  locator. Otherwise it's **Add step**, which adds the step open on its fields, as `addStep()`
  does today. Escape or ✕ closes the panel.

### Lists of annotations, in `<dd-test-editor>`

- A list whose items are objects, such as `annotate`'s `add` and `update`, draws one box per
  item, each with ✕, then **+ Add an item**. It no longer falls back to a JSON box.
- An object that takes exactly one of several keys draws a **Type** switch over its fields. An
  annotation's types are `outline`, `arrow`, `badge`, `callout`, `blur`, and `text`. Switching
  moves the target to the new key, so a picked element stays picked. The other type keys don't
  show under **+ Add a field…**.

### The element panel, in the Recorder

A pick opens a panel over the steps, in place of the Inspect tab:

- **Picked**: the element's text and tag, such as "“Add to cart”" and `button`. Then **Pick
  again** and ✕.
- **Find it by**: one row per locator. Each names its kind in words: **Test ID**, **ID**,
  **Text**, **Label**, **Field name**, **Class**, or **CSS**. Then its value, its rating, and the
  note from ADR 01270's table, including "N match; uses the first". The recommended locator is
  selected.
- **Then**: the element's suggested actions as chips. Click, Check it's on the page, Check its
  text, Screenshot it, Highlight, and for a text field Type. Then **More actions…**, which opens
  the action picker titled "More actions". Its categories are ADR 01270's groups, and it lists
  every action and variant, with search. **Capture for the docs** offers every annotation type
  on the element. They're Highlight it (`outline`), Point an arrow at it (`arrow`), Number it (`badge`),
  Add a callout (`callout`), Label it (`text`), and Blur it (`blur`). Actions that don't fit the element stay listed,
  disabled, with their reason. Its button is **Choose**: the picker closes, and the choice shows
  as a pressed chip before **More actions…**.
- **Adds step N**, with the step as one line of JSON. Under it are the step's options in
  `<dd-step-form>`. It has the same **Fields** and **JSON** tabs, fields, **More options**, and errors
  that an open step shows in `<dd-test-editor>`, for this one step. It starts from the chosen
  action with the selected locator, and choosing another action or locator starts it over. Then
  **Try it**, which runs the step as edited without adding it, and **Run and add**, which runs it
  and adds it if it passes. Both stay disabled while the step has errors. A failed run shows the
  runner's message in the footer, and adds nothing.
- On an app, the panel opens with the surface's screenshot and element tree above **Find it by**,
  as the Inspect tab showed them. Clicking the screenshot or a tree row picks.

### Look

The window and the editor follow `prefers-color-scheme`, with the editor's existing
`--dd-editor-*` properties. Dark is the canvas's palette: background `#0f1115`, rows `#161a21`,
lines `#232833`, accent `#4f8cff`, recording red `#ff5a52`, ratings green `#3fb871`, amber
`#e3a33b`, and red `#f06a6a`. Light uses the same accent and ratings on white. Text is Inter
where the system has it, else the system font. Touch targets are at least 32 px, and 44 px for
the panels' main buttons.

### What doesn't change

`record`'s flags, messages, exit codes, and saved spec. The editor's `spec`, `pick`, `addStep()`,
`validate()`, `change`, and `pickrequest`. The extension panel and Online get the new rows and
picker because they use the same editor.

### Consequences

- Good: the steps never leave the screen while a person adds a step by hand.
- Good: the common actions take one click, and all 27 stay two clicks away, searchable.
- Neutral: the extension panel's and Online's step lists change look with it.
- Bad: the panels cover the bottom of the list. **Pick element** and the row numbers keep the
  person oriented, and ✕ or Escape closes a panel.

### Confirmation

- `src/common/test/editor.test.js` covers the row number, locator line, and rating, and the
  **⋯** menu's four items. It covers the picker's categories, counts, search, no-match message,
  and both footer buttons, and `rateLocator()` for every kind. It covers an annotation list as
  boxes with a **Type** switch that keeps the target.
- `test/recorder-page-e2e.test.js` checks that the tabs are gone and that a pick opens the
  element panel with the ratings. **More actions…** opens `<dd-action-picker>`, and
  **Choose** sets the panel's step. **Run and add** adds the step, the recording row and footer
  show, and Escape closes a panel.
- `test/recorder-extension.test.js` still passes with the new rows.
- Docs: "Record a test" describes the panels in place of the Inspect tab, with new screenshots.

## Pros and Cons of the Options

### 1. Keep the tabs, shorter Inspect tab

- Good: the smallest change.
- Bad: the steps still leave the screen for every pick.

### 2. Split view

- Good: steps and inspector side by side.
- Bad: two columns of about 250 px each in a window beside Chrome, too narrow for locators.

### 3. One column with panels

- Good: one place to look, and room for each panel.
- Bad: a panel hides part of the list while it's open.
