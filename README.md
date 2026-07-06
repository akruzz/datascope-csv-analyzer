# DataScope

**A premium, local-first CSV analytics dashboard.** Upload a CSV file and instantly explore, clean, visualize, and analyze your data — entirely inside your browser. No backend, no API, no external services, no data uploads. Your data never leaves your device.

![DataScope preview](./preview.png)

---

## Features

### Upload
- Large drag-and-drop zone with a "Choose CSV File" fallback
- Instant metadata: filename, row count, column count, file size, upload time

### Dashboard KPIs
- Total rows, total columns, missing values, duplicate rows, numeric columns, categorical columns — all computed automatically on upload

### Table view
- Full-text search across every column
- Click-to-sort on any column (ascending / descending, type-aware)
- Pagination with configurable rows per page
- Sticky header, horizontal scrolling, and drag-to-resize columns

### Filters
- Add unlimited filter conditions combined with AND logic
- Operators adapt to the column type: **Contains**, **Equals**, **Greater than**, **Less than**, **Between**, and date comparisons (**Date equals / before / after**)

### Statistics
- Per-column summary: Mean, Median, Mode, Minimum, Maximum, Variance, Standard Deviation, Unique Values, Missing Values (numeric columns), with a categorical-friendly view for text columns

### Visualizations
- Bar, Line, Pie, Doughnut, Scatter, and Histogram charts powered by Chart.js
- Pick your own X axis, Y axis, and chart type — axis controls adapt to what each chart type needs

### Data cleaning
- Remove duplicate rows
- Remove empty rows
- Replace missing values in a chosen column
- Trim leading/trailing whitespace from every text cell
- Rename or delete any column
- Reset the dataset back to the original upload at any time

### Export
- Cleaned CSV
- JSON (array of row objects)
- Excel-compatible CSV (UTF-8 with byte-order mark)

---

## Tech stack

- **HTML5** — semantic, accessible markup
- **CSS3** — custom design system, no framework
- **Vanilla JavaScript (ES6+)** — no build step, no dependencies beyond Chart.js
- **[Chart.js](https://www.chartjs.org/)** — the only external library, used purely for rendering charts

No React, Vue, Angular, Bootstrap, Tailwind, or jQuery. Everything else is written from scratch.

---

## Installation

DataScope has no build step and no server-side component. Clone the repository and open the file directly, or serve it with any static file server.

```bash
git clone https://github.com/akruzz/datascope.git
cd datascope
```

Then either:

- **Open directly** — double-click `index.html`, or
- **Serve locally** (recommended, avoids browser file-access restrictions):

```bash
python3 -m http.server 8080
# then visit http://localhost:8080
```

### Deploying to GitHub Pages

1. Push this repository to GitHub.
2. In **Settings → Pages**, set the source to your default branch, root folder.
3. Your dashboard will be live at `https://<your-username>.github.io/<repo-name>/`.

---

## Usage

1. **Upload** a `.csv` file by dragging it onto the dropzone or clicking **Choose CSV File**.
2. Review the auto-generated **KPI cards** for an instant overview of your dataset.
3. Explore your data in the **Table** tab: search, sort, resize columns, and page through results.
4. Narrow the view with the **Filters** tab, combining as many conditions as you need.
5. Check the **Statistics** tab for a full numeric or categorical summary of any column.
6. Build a chart in the **Visualizations** tab by choosing a chart type and axes.
7. Clean your dataset in the **Data Cleaning** tab — duplicates, empty rows, missing values, whitespace, column renames, and column deletions are all one click away. **Reset dataset** restores the original upload at any time.
8. **Export** your cleaned dataset as CSV, JSON, or Excel-compatible CSV.

---

## Screenshots

| Upload & KPIs | Table & Filters |
|---|---|
| ![Dashboard overview](./preview.png) | *Add your own screenshots here as you customize the project* |

---

## Browser support

DataScope targets modern evergreen browsers (Chrome, Edge, Firefox, Safari). It uses standard, well-supported Web APIs: `FileReader`, `Blob`, and the Canvas API (via Chart.js).

---

## Privacy

DataScope makes no network requests involving your data. All parsing, cleaning, statistics, and chart generation happen locally in JavaScript, in memory, in your browser tab. Closing the tab discards everything unless you export it yourself.

---

## License

Released under the [MIT License](https://opensource.org/licenses/MIT). Free to use, modify, and distribute.

---

## Author

**Artem Kruzak**

- GitHub: [github.com/akruzz](https://github.com/akruzz)
- Instagram: [@artemkruzak](https://www.instagram.com/artemkruzak/)
