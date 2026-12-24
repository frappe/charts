import { test, expect } from '@playwright/test';

const axisData = {
    labels: ['Mon', 'Tue', 'Wed', 'Thu', 'Fri'],
    datasets: [
        { name: 'This week', values: [10, 40, 30, 50, 20] },
        { name: 'Last week', values: [20, 30, 25, 45, 35] }
    ]
};

const sliceData = {
    labels: ['Open', 'In review', 'Done'],
    datasets: [{ values: [14, 6, 27] }]
};

let errors;

test.beforeEach(async ({ page }) => {
    errors = [];
    page.on('pageerror', error => errors.push(error.message));
    await page.goto('/playwright/index.html');
});

test.afterEach(() => {
    expect(errors).toEqual([]);
});

const render = (page, options) => page.evaluate(o => window.renderChart(o), options);

test('bar chart draws one bar per value', async ({ page }) => {
    await render(page, { type: 'bar', data: axisData });
    await expect(page.locator('#chart .dataset-units path')).toHaveCount(10);
    await expect(page.locator('#chart .x.axis text')).toHaveText(axisData.labels);
});

test('line chart draws one line per dataset', async ({ page }) => {
    await render(page, { type: 'line', data: axisData });
    await expect(page.locator('#chart path.line-graph-path')).toHaveCount(2);
});

test('mixed chart draws bars and a line', async ({ page }) => {
    await render(page, {
        type: 'axis-mixed',
        data: {
            labels: axisData.labels,
            datasets: [
                { name: 'Sales', chartType: 'bar', values: [10, 40, 30, 50, 20] },
                { name: 'Target', chartType: 'line', values: [20, 30, 25, 45, 35] }
            ]
        }
    });
    await expect(page.locator('#chart .dataset-bars path')).toHaveCount(5);
    await expect(page.locator('#chart path.line-graph-path')).toHaveCount(1);
});

test('a line in a stacked chart does not become part of the stack', async ({ page }) => {
    const labels = ['Jan', 'Feb', 'Mar'];
    const bars = [
        { name: 'Sales', chartType: 'bar', values: [10, 40, 30] },
        { name: 'Services', chartType: 'bar', values: [5, 10, 10] }
    ];
    const line = { name: 'Target', chartType: 'line', values: [50, 45, 25] };
    const draw = datasets => render(page, {
        type: 'axis-mixed',
        barOptions: { stacked: 1 },
        valuesOverPoints: 1,
        data: { labels, datasets }
    });
    // read in one step: the chart redraws itself once after it is added to the page
    const stack = () => page.evaluate(() => {
        const box = el => el.getBoundingClientRect();
        const bars = [...document.querySelectorAll('#chart .dataset-bars path')].map(box);
        return {
            bars: bars.map(b => [Math.round(b.top), Math.round(b.bottom)]),
            totals: [...document.querySelectorAll('#chart .dataset-bars .data-point-value')].map(el => el.textContent),
            top: window.chart.state.yExtremes,
            yLabels: window.chart.state.yAxis.labels
        };
    });

    await draw([...bars, line]);
    const expected = await stack();
    expect(expected.bars).toHaveLength(6);
    expect(expected.totals).toEqual(['15', '50', '40']);
    expect(expected.yLabels).toEqual([0, 10, 20, 30, 40, 50]);
    // the first bar of every column stands on the zero line
    expect(new Set(expected.bars.slice(0, 3).map(b => b[1])).size).toBe(1);

    for (const datasets of [[line, ...bars], [bars[0], line, bars[1]]]) {
        await draw(datasets);
        expect(await stack()).toEqual(expected);
    }
});

test('time x axis spaces line points by date', async ({ page }) => {
    const data = { labels: ['2017-01-01', '2017-01-02', '2017-01-10'], datasets: [{ values: [1, 2, 10] }] };
    const gaps = () => page.evaluate(() => {
        const p = window.chart.state.xAxis.positions;
        return [p[1] - p[0], p[2] - p[1]];
    });
    await render(page, { type: 'line', data });
    const [even1, even2] = await gaps();
    expect(even2).toBeCloseTo(even1, 1);
    await render(page, { type: 'line', data, axisOptions: { xAxisType: 'time' } });
    const [day, week] = await gaps();
    expect(week / day).toBeCloseTo(8, 1);
});

test('x axis labels can be rotated', async ({ page }) => {
    const data = { labels: ['Frappe Technologies', 'Acme Corporation', 'Globex'], datasets: [{ values: [3, 5, 2] }] };
    const labels = page.locator('#chart .x.axis text');
    await render(page, { type: 'bar', data });
    await expect(labels.first()).not.toHaveAttribute('transform', /rotate/);
    await render(page, { type: 'bar', data, axisOptions: { xAxisLabelRotation: 45 } });
    await expect(labels).toHaveCount(3);
    await expect(labels.first()).toHaveAttribute('transform', /rotate\(-45/);
    await expect(labels.nth(1)).toHaveText('Acme Corporation');
});

test('close line values over points do not overlap', async ({ page }) => {
    await render(page, { type: 'line', valuesOverPoints: 1, data: { labels: ['Jan', 'Feb'], datasets: [{ values: [1500, 1968] }, { values: [900, 1967] }] } });
    const boxes = await page.locator('#chart .data-point-value').evaluateAll(els => els.filter(e => e.textContent.startsWith('196')).map(e => e.getBoundingClientRect().toJSON()));
    expect(boxes).toHaveLength(2);
    expect(boxes[0].bottom <= boxes[1].top || boxes[1].bottom <= boxes[0].top).toBe(true);
});

test('axis titles are drawn when set', async ({ page }) => {
    await render(page, { type: 'line', data: axisData });
    await expect(page.locator('#chart .axis-title')).toHaveCount(0);
    await render(page, { type: 'line', data: axisData, axisOptions: { xAxisTitle: 'Day', yAxisTitle: 'Visits' } });
    await expect(page.locator('#chart .axis-title')).toHaveText(['Day', 'Visits']);
});

test('height 100% follows the parent height', async ({ page }) => {
    const style = await page.addStyleTag({ content: '#chart > div { height: 400px }' });
    await render(page, { type: 'line', data: axisData, height: '100%' });
    await expect(page.locator('#chart svg.frappe-chart')).toHaveAttribute('height', '400');
    await style.evaluate(el => { el.textContent = '#chart > div { height: 300px }'; });
    await expect(page.locator('#chart svg.frappe-chart')).toHaveAttribute('height', '300');
});

test('axes can be hidden', async ({ page }) => {
    await render(page, { type: 'line', data: axisData, axisOptions: { hideXAxis: 1, hideYAxis: 1 } });
    await expect(page.locator('#chart .x.axis text, #chart .y.axis text')).toHaveCount(0);
    await expect(page.locator('#chart path.line-graph-path')).toHaveCount(2);
});

test('clicking a column on an axis chart calls onClick', async ({ page }) => {
    await page.evaluate(data => {
        window.clicked = null;
        window.renderChart({ type: 'bar', data, onClick: point => { window.clicked = point; } });
    }, axisData);
    await page.locator('#chart .dataset-units path').nth(2).click({ force: true });
    expect(await page.evaluate(() => window.clicked)).toEqual({ index: 2, label: 'Wed', values: [30, 25] });
});

test('the left side of the first bar shows and selects the first column', async ({ page }) => {
    await page.evaluate(data => {
        window.clicked = null;
        window.renderChart({
            type: 'bar', data, barOptions: { spaceRatio: 0.1, maxWidth: 0 },
            onClick: point => { window.clicked = point; }
        });
    }, axisData);
    const bar = await page.locator('#chart .dataset-units path').first().boundingBox();
    await page.mouse.click(bar.x + bar.width / 4, bar.y + bar.height / 2);
    expect(await page.evaluate(() => window.clicked)).toEqual({ index: 0, label: 'Mon', values: [10, 20] });
    await expect(page.locator('#chart .graph-svg-tip')).toContainText('Mon');
});

test('the side margins do not select a column or keep a tooltip open', async ({ page }) => {
    await page.evaluate(data => {
        window.clicked = null;
        window.renderChart({ type: 'bar', data, onClick: point => { window.clicked = point; } });
    }, axisData);
    const chart = await page.locator('#chart .chart-container').boundingBox();
    const tip = page.locator('#chart .graph-svg-tip');
    for (const offset of [chart.width - 5, 5]) {
        await page.mouse.move(chart.x + chart.width / 2, chart.y + chart.height / 2);
        await expect(tip).toHaveCSS('opacity', '1');
        await page.mouse.click(chart.x + offset, chart.y + chart.height / 2);
        expect(await page.evaluate(() => window.clicked)).toBeNull();
        await expect(tip).toHaveCSS('opacity', '0');
    }
});

test('horizontal bar chart shows a row per label with its value', async ({ page }) => {
    await render(page, { type: 'bar', barOptions: { horizontal: 1 }, data: { labels: ['India', 'Kenya'], datasets: [{ values: [48200, 6100] }] } });
    await expect(page.locator('#chart .horizontal-bar-label')).toHaveCount(2);
    await expect(page.locator('#chart .horizontal-bar-label').first()).toContainText('India');
    await expect(page.locator('#chart .horizontal-bar-value')).toHaveCount(2);
});

test('donut chart draws a slice per label and reports clicks', async ({ page }) => {
    await page.evaluate(() => {
        window.clicked = null;
        window.renderChart({
            type: 'donut',
            data: { labels: ['Open', 'In review', 'Done'], datasets: [{ values: [14, 6, 27] }] },
            onClick: (slice) => { window.clicked = slice; }
        });
    });
    const slices = page.locator('#chart .donut-path');
    await expect(slices).toHaveCount(3);
    await page.locator('#chart .donut-legend-item').nth(2).click({ force: true });
    expect(await page.evaluate(() => window.clicked)).toEqual({ index: 2, label: 'Done', value: 27 });
});

test('pie chart draws a slice per label', async ({ page }) => {
    await render(page, { type: 'pie', data: sliceData });
    await expect(page.locator('#chart .pie-path')).toHaveCount(3);
});

test('percentage chart draws a part per label', async ({ page }) => {
    await render(page, { type: 'percentage', data: sliceData });
    await expect(page.locator('#chart .percentage-bar')).toHaveCount(3);
});

test('pie and donut legends can sit beside the chart', async ({ page }) => {
    for (const type of ['pie', 'donut']) {
        await render(page, { type, legendPosition: 'right', data: sliceData });
        await expect.poll(() => page.evaluate(type => {
            const legend = document.querySelector('#chart .chart-legend');
            const slices = [...document.querySelectorAll(`#chart .${type}-path`)];
            if (!legend || !slices.length) return false;
            return legend.getBoundingClientRect().left >= Math.max(...slices.map(e => e.getBoundingClientRect().right));
        }, type)).toBe(true);
    }
});

test('heatmap draws a square per day', async ({ page }) => {
    await page.evaluate(() => window.renderChart({
        type: 'heatmap',
        data: { start: new Date(2026, 0, 4), end: new Date(2026, 1, 28), dataPoints: { [Date.UTC(2026, 0, 10) / 1000]: 4 } }
    }));
    expect(await page.locator('#chart rect.day').count()).toBeGreaterThanOrEqual(50);
});

test('data points can be added, removed and replaced', async ({ page }) => {
    await render(page, { type: 'bar', data: axisData });
    const bars = page.locator('#chart .dataset-units path');
    await expect(bars).toHaveCount(10);
    await page.evaluate(() => window.chart.addDataPoint('Sat', [60, 15]));
    await expect(bars).toHaveCount(12);
    await page.evaluate(() => window.chart.removeDataPoint());
    await expect(bars).toHaveCount(10);
    await page.evaluate(() => window.chart.update({ labels: ['A', 'B'], datasets: [{ values: [1, 2] }, { values: [3, 4] }] }));
    await expect(bars).toHaveCount(4);
});

test('hovering a column shows every value in it', async ({ page }) => {
    await page.evaluate(data => window.renderChart({ type: 'bar', data, tooltipOptions: { formatTooltipY: d => d + ' visits' } }), axisData);
    const box = await page.locator('#chart svg').first().boundingBox();
    const tooltip = page.locator('#chart .graph-svg-tip');
    await expect(async () => {
        await page.mouse.move(box.x + 10, box.y + 10);
        await page.mouse.move(box.x + box.width * 0.5, box.y + box.height * 0.5);
        await expect(tooltip).toContainText('30 visits', { timeout: 300 });
    }).toPass();
    await expect(tooltip).toContainText('Wed');
    await expect(tooltip).toContainText('25 visits');
});

test('markers are drawn on axis charts', async ({ page }) => {
    await render(page, {
        type: 'line',
        data: Object.assign({}, axisData, {
            xMarkers: [{ label: 'Today', value: 'Wed' }],
            yMarkers: [{ label: 'Goal', value: 45 }]
        })
    });
    await expect(page.locator('#chart .x-markers')).toContainText('Today');
    await expect(page.locator('#chart')).toContainText('Goal');
});

test('export downloads the chart as SVG', async ({ page }) => {
    await render(page, { type: 'bar', title: 'Visitors', data: axisData });
    const [download] = await Promise.all([
        page.waitForEvent('download'),
        page.evaluate(() => window.chart.export())
    ]);
    expect(download.suggestedFilename()).toBe('Visitors.svg');
});

test('y axis of decimal data on a step starts at the data', async ({ page }) => {
    // 0.3 / 0.1 is 2.9999999999999996 in floating point, which put an extra 0.2 below the data;
    // the same data times ten starts at 3
    const yLabels = () => page.locator('#chart .y.axis text').allTextContents();
    await render(page, { type: 'line', data: { labels: ['a', 'b', 'c'], datasets: [{ values: [3, 5, 7] }] } });
    expect(await yLabels()).toEqual(['3', '4', '5', '6', '7']);
    await render(page, { type: 'line', data: { labels: ['a', 'b', 'c'], datasets: [{ values: [0.3, 0.5, 0.7] }] } });
    expect(await yLabels()).toEqual(['0.3', '0.4', '0.5', '0.6', '0.7']);
});

test('rgb colors with small components keep their value', async ({ page }) => {
    await render(page, { type: 'bar', data: axisData, colors: ['rgb(1, 2, 3)', 'rgb(255, 0, 16)'] });
    const colors = await page.evaluate(() => window.chart.colors.slice(0, 2));
    expect(colors).toEqual(['#010203', '#ff0010']);
});
