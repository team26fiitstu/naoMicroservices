import { expect, test, type Page } from "@playwright/test";

const graphUrl = "/choreography/test-graph";
const initialGraph = {
  id: "test-graph",
  name: "Tréning",
  initial_state: "a",
  states: [
    { id: "a", exercise_id: "one", label: "Rozcvička", x: 0, y: 0 },
    { id: "b", exercise_id: "two", label: "Oddych", x: 340, y: 0 },
  ],
  transitions: [
    { id: "t1", from: "a", to: "b", label: "Vpred" },
    { id: "t2", from: "b", to: "a", label: "Späť" },
    { id: "t3", from: "b", to: "b", label: "Zopakovať" },
  ],
};

async function openGraph(page: Page, editor: "maxgraph" | "reactflow" = "reactflow") {
  const server = { graph: structuredClone(initialGraph), saves: 0, failNext: false, omitBends: false };
  await page.route("**/run/current", (route) => route.fulfill({ json: null }));
  await page.route("**/exercise/list", (route) => route.fulfill({ json: [] }));
  await page.route(`**${graphUrl}`, async (route) => {
    if (route.request().method() === "PUT") {
      server.saves++;
      if (server.failNext) {
        server.failNext = false;
        await route.fulfill({ status: 500, json: { error: "Test save failure" } });
        return;
      }
      server.graph = { id: server.graph.id, ...route.request().postDataJSON() };
      if (server.omitBends) {
        server.graph.transitions = server.graph.transitions.map((transition) => ({
          ...transition,
          bend_points: undefined,
        }));
      }
    }
    await route.fulfill({ json: server.graph });
  });
  await page.goto(editor === "reactflow" ? "/choreographies/test-graph?editor=reactflow" : "/choreographies/test-graph");
  if (editor === "maxgraph") {
    await expect(page.locator("[data-maxgraph-canvas]").getByText("Oddych", { exact: true })).toBeVisible();
    await page.getByRole("button", { name: "Prispôsobiť graf" }).click();
    return server;
  }
  await expect(node(page, "a")).toBeVisible();
  await expect(edge(page, "t1")).toHaveCount(1);
  // Finish fitting the measured graph before capturing pointer coordinates.
  await page.getByRole("button", { name: "Prispôsobiť graf" }).click();
  await page.evaluate(() => new Promise<void>((resolve) => requestAnimationFrame(() => resolve())));
  return server;
}

const node = (page: Page, id: string) => page.locator(`.react-flow__node[data-id="${id}"]`);
const edge = (page: Page, id: string) => page.getByTestId(`rf__edge-${id}`).locator(".react-flow__edge-interaction");

async function connect(page: Page, from: string, to: string) {
  const source = node(page, from).locator(".source");
  const target = node(page, to).locator(".target");
  await expect(source).toBeVisible();
  const start = (await source.boundingBox())!;
  const end = (await target.boundingBox())!;
  await page.mouse.move(start.x + start.width / 2, start.y + start.height / 2);
  await page.mouse.down();
  await page.mouse.move(end.x + end.width / 2, end.y + end.height / 2, { steps: 14 });
  await page.mouse.up();
  return page.getByRole("dialog");
}

async function segmentPoint(page: Page, id: string, index: number, fraction: number) {
  return page.getByTestId(`rf__edge-${id}`).locator(`[data-transition-segment="${index}"]`).evaluate((line: SVGLineElement, t) => {
    const x = line.x1.baseVal.value + (line.x2.baseVal.value - line.x1.baseVal.value) * t;
    const y = line.y1.baseVal.value + (line.y2.baseVal.value - line.y1.baseVal.value) * t;
    const screen = new DOMPoint(x, y).matrixTransform(line.getScreenCTM()!);
    return { x, y, screenX: screen.x, screenY: screen.y };
  }, fraction);
}

async function selectEdge(page: Page, id: string) {
  const path = edge(page, id);
  const point = await path.evaluate((element: SVGGeometryElement) => {
    const center = element.getPointAtLength(element.getTotalLength() / 2);
    const { x, y } = center.matrixTransform(element.getScreenCTM()!);
    return { x, y };
  });
  await page.mouse.click(point.x, point.y);
}

test("creates, renames and removes a transition through whole-graph saves", async ({ page }) => {
  const server = await openGraph(page);
  const dialog = await connect(page, "a", "b");
  const label = dialog.getByRole("textbox", { name: "Názov prechodu" });
  const add = dialog.getByRole("button", { name: "Pridať", exact: true });
  await label.fill("   ");
  await expect(add).toBeDisabled();
  expect(server.saves).toBe(0);
  await label.fill("  Nový prechod  ");
  await add.click();
  await expect.poll(() => server.graph.transitions.length).toBe(4);
  const added = server.graph.transitions[3];
  expect(added).toEqual({ id: expect.any(String), from: "a", to: "b", label: "Nový prechod" });
  expect(new Set(server.graph.transitions.map((transition) => transition.id)).size).toBe(4);

  await selectEdge(page, added.id);
  const rename = page.getByRole("textbox", { name: "Názov prechodu" });
  await expect(rename).toHaveValue("Nový prechod");
  await rename.fill("   ");
  await rename.press("Enter");
  await expect(rename).toHaveValue("Nový prechod");
  expect(server.saves).toBe(1);
  await rename.fill("Ďalší krok");
  await rename.press("Enter");
  await expect.poll(() => server.graph.transitions[3].label).toBe("Ďalší krok");

  await page.reload();
  await expect(page.getByText("Ďalší krok", { exact: true })).toBeVisible();
  await selectEdge(page, added.id);
  await page.getByRole("button", { name: "Odstrániť prechod" }).click();
  await expect(edge(page, added.id)).toHaveCount(0);
  await expect.poll(() => server.graph.transitions).toEqual(initialGraph.transitions);
});

test("allows a new self-transition", async ({ page }) => {
  const server = await openGraph(page);
  const dialog = await connect(page, "a", "a");
  await dialog.getByRole("textbox").fill("Opakovať rozcvičku");
  await dialog.getByRole("button", { name: "Pridať", exact: true }).click();
  await expect.poll(() => server.graph.transitions.at(-1)).toMatchObject({ from: "a", to: "a", label: "Opakovať rozcvičku" });
});

test("requires a different initial state before removal and removes all incident edges", async ({ page }) => {
  const server = await openGraph(page);
  const initialMarker = (id: string) => node(page, id).getByRole("img", { name: "Počiatočný stav", exact: true });
  await expect(initialMarker("a")).toBeVisible();
  await expect(initialMarker("b")).toHaveCount(0);
  await node(page, "b").click();
  await page.getByRole("button", { name: "Nastaviť ako počiatočný" }).click();
  await expect.poll(() => server.graph.initial_state).toBe("b");
  await expect(initialMarker("a")).toHaveCount(0);
  await expect(initialMarker("b")).toBeVisible();
  await page.reload();
  await expect(initialMarker("b")).toBeVisible();
  await node(page, "b").click();
  const remove = page.getByRole("button", { name: "Odstrániť z choreografie" });
  await expect(remove).toBeDisabled();
  await expect(page.getByText("Pred odstránením nastavte iný stav ako počiatočný.")).toBeVisible();

  await node(page, "a").click();
  await page.getByRole("button", { name: "Nastaviť ako počiatočný" }).click();
  await node(page, "b").click();
  await remove.click();
  await page.getByRole("alertdialog").getByRole("button", { name: "Odstrániť", exact: true }).click();
  await expect(node(page, "b")).toHaveCount(0);
  await expect.poll(() => server.graph).toEqual({
    ...initialGraph,
    states: [initialGraph.states[0]],
    transitions: [],
  });
  expect(server.saves).toBe(3);
});

test("restores the server graph when a transition save fails", async ({ page }) => {
  const server = await openGraph(page);
  server.failNext = true;
  await selectEdge(page, "t1");
  const rename = page.getByRole("textbox", { name: "Názov prechodu" });
  await rename.fill("Neuložený názov");
  await rename.press("Enter");
  await expect(page.getByText(/Uloženie zlyhalo/)).toBeVisible();
  await expect(page.getByText("Vpred", { exact: true })).toBeVisible();
  await expect(rename).toHaveValue("Vpred");
  expect(server.graph).toEqual(initialGraph);

  await rename.fill("Uložený názov");
  await rename.press("Enter");
  await expect.poll(() => server.graph.transitions[0].label).toBe("Uložený názov");
});

test("locks graph editing during a run and sends a signal when an outgoing edge is clicked", async ({ page }) => {
  const server = await openGraph(page);
  const run = {
    run_id: "test-run",
    choreography_id: "test-graph",
    state_id: "a",
    status: "waiting",
    outgoing_transitions: [initialGraph.transitions[0]],
    error: null,
  };
  let signal: unknown;
  await page.route("**/choreography/test-graph/run", (route) => route.fulfill({ json: run }));
  await page.route("**/run/test-run", (route) => route.fulfill({ json: run }));
  await page.route("**/run/test-run/signal", async (route) => {
    signal = route.request().postDataJSON();
    await route.fulfill({ json: run });
  });

  await page.getByRole("button", { name: "Spustiť" }).click();
  await expect(page.getByRole("button", { name: "Zastaviť" })).toBeVisible();
  await page.keyboard.press("Delete");
  await expect(edge(page, "t1")).toHaveCount(1);
  await expect(node(page, "a").locator(".source")).not.toHaveClass(/\bconnectable\b/);
  await selectEdge(page, "t1");
  await expect.poll(() => signal).toEqual({ transition_id: "t1" });
  await expect(page.getByRole("textbox", { name: "Názov prechodu" })).toHaveCount(0);
  expect(server.saves).toBe(0);
});

test("saves sharp bends in segment order, restores them on reload, and rolls back a failed save", async ({ page }) => {
  const pageErrors: string[] = [];
  page.on("pageerror", (error) => pageErrors.push(error.message));
  const server = await openGraph(page);
  const savedPoints = () => (server.graph.transitions[0] as { bend_points?: { x: number; y: number }[] }).bend_points;
  const transition = page.getByTestId("rf__edge-t1").locator(".react-flow__edge-path");
  const label = page.getByText("Vpred", { exact: true });
  const point = (index: number) => page.getByRole("button", { name: `Bod ohybu ${index}`, exact: true });
  const midpoint = (index: number) => page.getByRole("button", { name: `Pridať bod ohybu na úseku ${index}`, exact: true });
  const straight = /^M[^L]+L[^LQC]+$/;
  await expect(transition).toHaveAttribute("d", straight);
  await label.click();
  await expect(midpoint(1)).toBeVisible();

  const drag = async (control: ReturnType<typeof point>, dx: number, dy: number) => {
    const box = (await control.boundingBox())!;
    const x = box.x + box.width / 2;
    const y = box.y + box.height / 2;
    const path = await transition.getAttribute("d");
    const saves = server.saves;
    await page.mouse.move(x, y);
    await page.mouse.down();
    await page.mouse.move(x + dx, y + dy, { steps: 8 });
    await expect(transition).not.toHaveAttribute("d", path!);
    expect(server.saves).toBe(saves);
    await page.mouse.up();
    await expect.poll(() => server.saves).toBe(saves + 1);
  };

  await drag(midpoint(1), 24, 74);
  const first = savedPoints()![0];
  await drag(midpoint(1), -5, 28);
  expect(savedPoints()).toHaveLength(2);
  expect(savedPoints()![1]).toEqual(first);
  await drag(point(1), 8, 24);
  expect(savedPoints()![1]).toEqual(first);
  const saved = structuredClone(savedPoints());
  await expect(transition).toHaveAttribute("d", /^M[^QC]+$/);

  await page.reload();
  await expect(label).toBeVisible();
  await label.click();
  await expect(point(1)).toBeVisible();
  await expect(point(2)).toBeVisible();
  expect(savedPoints()).toEqual(saved);

  server.failNext = true;
  await drag(point(1), 12, 16);
  await expect(page.getByText(/Uloženie zlyhalo/)).toBeVisible();
  await expect.poll(() => server.graph.transitions[0]).toMatchObject({ bend_points: saved });

  await point(1).click({ button: "right" });
  await expect.poll(savedPoints).toEqual([first]);
  await point(1).press("Delete");
  await expect.poll(savedPoints).toEqual([]);
  await expect(transition).toHaveAttribute("d", straight);
  expect(pageErrors).toEqual([]);
});


test("reports a server that returns success without storing bends", async ({ page }) => {
  const server = await openGraph(page);
  server.omitBends = true;
  await page.getByText("Vpred", { exact: true }).click();
  await page.getByRole("button", { name: "Pridať bod ohybu na úseku 1", exact: true }).press("Enter");
  await expect(page.getByText(/Server neuložil body ohybu/)).toBeVisible();
  await expect(page.getByRole("button", { name: "Bod ohybu 1", exact: true })).toHaveCount(0);
  expect(server.saves).toBe(1);
});


test("draws a rectangular repeat and adds only one point from a segment midpoint", async ({ page }) => {
  const server = await openGraph(page);
  const loop = page.getByTestId("rf__edge-t3").locator(".react-flow__edge-path");
  await expect(loop).toHaveAttribute("d", /^M[^L]+(?:L[^LQC]+){5}$/);
  const commands = (await loop.getAttribute("d"))!.match(/[ML](-?[\d.]+) (-?[\d.]+)/g)!;
  const vertices = commands.map((command) => command.slice(1).split(" ").map(Number));
  for (const [index, [x, y]] of vertices.slice(1).entries()) {
    const [previousX, previousY] = vertices[index];
    expect(x === previousX || y === previousY).toBe(true);
  }

  await page.getByText("Zopakovať", { exact: true }).click();
  await page.getByRole("button", { name: "Pridať bod ohybu na úseku 3", exact: true }).press("Enter");
  const saved = () => (server.graph.transitions[2] as { bend_points?: unknown[] }).bend_points;
  await expect.poll(() => saved()?.length).toBe(1);
  await expect(page.locator("[data-transition-bend]")).toHaveCount(1);
  for (const midpoint of await page.locator("[data-transition-midpoint]").all()) {
    await expect(midpoint).toHaveCSS("opacity", "0");
  }

  await page.reload();
  await page.getByText("Zopakovať", { exact: true }).click();
  await expect(page.locator("[data-transition-bend]")).toHaveCount(1);
});

test("turns an automatic detour during a drag into saved editable corners", async ({ page }) => {
  const server = await openGraph(page);
  const label = page.getByText("Vpred", { exact: true });
  const point = (index: number) => page.getByRole("button", { name: `Bod ohybu ${index}`, exact: true });
  const saved = () => (server.graph.transitions[0] as { bend_points?: { x: number; y: number }[] }).bend_points;
  await label.click();
  const midpoint = page.getByRole("button", { name: "Pridať bod ohybu na úseku 1", exact: true });
  await expect(midpoint).toBeVisible();

  const midpointBox = (await midpoint.boundingBox())!;
  const targetBox = (await node(page, "b").boundingBox())!;
  await page.mouse.move(midpointBox.x + midpointBox.width / 2, midpointBox.y + midpointBox.height / 2);
  await page.mouse.down();
  await page.mouse.move(targetBox.x + targetBox.width / 3, targetBox.y + targetBox.height + 60, { steps: 12 });
  await expect(page.locator("[data-transition-bend-preview]")).toHaveCount(2);
  expect(server.saves).toBe(0);
  await page.mouse.up();
  await expect.poll(() => saved()?.length).toBe(3);
  await expect(point(2)).toBeVisible();
  await expect(point(3)).toBeVisible();

  const original = structuredClone(saved()!);
  const elbow = (await point(2).boundingBox())!;
  await page.mouse.move(elbow.x + elbow.width / 2, elbow.y + elbow.height / 2);
  await page.mouse.down();
  await page.mouse.move(elbow.x - 20, elbow.y + 20, { steps: 8 });
  await page.mouse.up();
  await expect.poll(() => saved()?.[1]).not.toEqual(original[1]);
  expect(saved()).toHaveLength(3);

  await page.reload();
  await label.click();
  await expect(page.locator("[data-transition-bend]")).toHaveCount(3);
});

test("shows automatic corners on selection and lets the user drag one directly", async ({ page }) => {
  const server = await openGraph(page);
  const label = page.getByText("Zopakovať", { exact: true });
  const automatic = page.getByRole("button", { name: "Automatický bod ohybu 2", exact: true });
  await expect(automatic).toHaveCount(0);
  await label.click();
  await expect(page.locator("[data-transition-automatic-bend]")).toHaveCount(4);
  await expect(automatic).toBeVisible();
  expect(server.saves).toBe(0);

  const box = (await automatic.boundingBox())!;
  const x = box.x + box.width / 2;
  const y = box.y + box.height / 2;
  const transition = page.getByTestId("rf__edge-t3").locator(".react-flow__edge-path");
  const original = await transition.getAttribute("d");
  await page.mouse.move(x, y);
  await page.mouse.down();
  await page.mouse.move(x + 24, y - 25, { steps: 8 });
  await expect(transition).not.toHaveAttribute("d", original!);
  await page.mouse.up();
  const saved = () => (server.graph.transitions[2] as { bend_points?: unknown[] }).bend_points;
  await expect.poll(() => saved()?.length).toBe(4);

  await page.reload();
  await label.click();
  await expect(page.locator("[data-transition-bend]")).toHaveCount(4);
});


test("drags the chosen segment and centers the label at half the full path", async ({ page }) => {
  const server = await openGraph(page);
  const label = page.getByText("Vpred", { exact: true });
  const saved = () => (server.graph.transitions[0] as { bend_points?: { x: number; y: number }[] }).bend_points;
  await label.click();
  await expect(page.getByRole("button", { name: "Pridať bod ohybu", exact: true })).toHaveCount(0);

  const first = await segmentPoint(page, "t1", 0, 0.3);
  await page.mouse.move(first.screenX, first.screenY);
  await page.mouse.down();
  await page.mouse.move(first.screenX, first.screenY + 65, { steps: 8 });
  await page.mouse.up();
  await expect.poll(() => saved()?.length).toBe(1);
  expect(saved()![0].x).toBeCloseTo(first.x, 0);

  const existing = structuredClone(saved()![0]);
  const chosen = await segmentPoint(page, "t1", 0, 0.28);
  await page.mouse.click(chosen.screenX, chosen.screenY);
  expect(server.saves).toBe(1);
  await page.mouse.down();
  await page.mouse.move(chosen.screenX, chosen.screenY - 30, { steps: 8 });
  await page.mouse.up();
  await expect.poll(() => saved()?.length).toBe(2);
  expect(saved()![0].x).toBeCloseTo(chosen.x, 0);
  expect(saved()![1]).toEqual(existing);

  await page.reload();
  await expect(label).toBeVisible();
  const edgePath = page.getByTestId("rf__edge-t1").locator(".react-flow__edge-path");
  await expect.poll(() => edgePath.evaluate((path: SVGGeometryElement) => {
    const center = path.getPointAtLength(path.getTotalLength() / 2).matrixTransform(path.getScreenCTM()!);
    const labelBounds = document.querySelector('[data-transition-label][title="Vpred"]')!.getBoundingClientRect();
    return Math.hypot(center.x - labelBounds.x - labelBounds.width / 2, center.y - labelBounds.y - labelBounds.height / 2);
  })).toBeLessThan(1);
});


test("deletes only the selected transition with Delete or Backspace", async ({ page }) => {
  const server = await openGraph(page);
  await node(page, "a").click();
  await page.keyboard.press("Delete");
  await expect(page.getByRole("alertdialog")).toHaveCount(0);
  await expect(node(page, "a")).toBeVisible();
  expect(server.saves).toBe(0);

  await page.getByText("Vpred", { exact: true }).click();
  const rename = page.getByRole("textbox", { name: "Názov prechodu" });
  await rename.focus();
  await rename.press("Backspace");
  await expect(rename).toHaveValue("Vpre");
  await rename.press("Escape");
  expect(server.saves).toBe(0);

  await page.getByText("Vpred", { exact: true }).click();
  await page.keyboard.press("Delete");
  await expect(edge(page, "t1")).toHaveCount(0);
  await expect.poll(() => server.graph.transitions.map(({ id }) => id)).toEqual(["t2", "t3"]);

  await page.getByText("Späť", { exact: true }).click();
  await page.keyboard.press("Backspace");
  await expect(edge(page, "t2")).toHaveCount(0);
  await expect.poll(() => server.graph.transitions.map(({ id }) => id)).toEqual(["t3"]);
  expect(server.graph.states).toEqual(initialGraph.states);
  expect(server.saves).toBe(2);

  await page.reload();
  await expect(edge(page, "t3")).toHaveCount(1);
  await expect(edge(page, "t1")).toHaveCount(0);
  await expect(edge(page, "t2")).toHaveCount(0);
});


test("Delete and Backspace open state removal confirmation and preserve the initial state", async ({ page }) => {
  const server = await openGraph(page);
  const dialog = page.getByRole("alertdialog");
  await node(page, "a").click();
  await page.keyboard.press("Backspace");
  await expect(dialog).toHaveCount(0);

  await node(page, "b").click();
  await page.keyboard.press("Delete");
  await expect(dialog).toBeVisible();
  await expect(node(page, "b")).toBeVisible();
  expect(server.saves).toBe(0);
  await dialog.getByRole("button", { name: "Zrušiť" }).click();
  await expect(dialog).toHaveCount(0);

  await node(page, "b").click();
  await page.keyboard.press("Backspace");
  await expect(dialog).toBeVisible();
  await dialog.getByRole("button", { name: "Odstrániť", exact: true }).click();
  await expect(node(page, "b")).toHaveCount(0);
  await expect.poll(() => server.graph.states).toEqual([initialGraph.states[0]]);
  expect(server.graph.transitions).toEqual([]);
  expect(server.graph.initial_state).toBe("a");
  expect(server.saves).toBe(1);
});

test("waits for the saved graph before starting and never reuses a removed transition ID", async ({ page }) => {
  const server = await openGraph(page);
  let allowSave!: () => void;
  const permit = new Promise<void>((resolve) => { allowSave = resolve; });
  let blocked = false;
  await page.route(`**${graphUrl}`, async (route) => {
    if (route.request().method() === "PUT" && !blocked) {
      blocked = true;
      await permit;
    }
    await route.fallback();
  });
  let startGraph: typeof initialGraph | undefined;
  let finishStart!: () => void;
  const starting = new Promise<void>((resolve) => { finishStart = resolve; });
  await page.route("**/choreography/test-graph/run", async (route) => {
    startGraph = structuredClone(server.graph);
    await starting;
    await route.fulfill({ json: {
      run_id: "test-run", choreography_id: "test-graph", state_id: "a", status: "waiting",
      outgoing_transitions: server.graph.transitions.filter((transition) => transition.from === "a"), error: null,
    } });
  });

  await page.getByText("Vpred", { exact: true }).click();
  await page.getByRole("button", { name: "Odstrániť prechod" }).click();
  const dialog = await connect(page, "a", "a");
  await dialog.getByRole("textbox").fill("Nový prechod");
  await dialog.getByRole("button", { name: "Pridať", exact: true }).click();
  const start = page.getByRole("button", { name: "Spustiť" });
  await expect(start).toBeDisabled();
  expect(startGraph).toBeUndefined();
  allowSave();

  await expect(start).toBeEnabled();
  await start.click();
  await expect.poll(() => startGraph?.transitions.length).toBe(3);
  const added = startGraph!.transitions.find((transition) => transition.label === "Nový prechod");
  expect(added).toMatchObject({ from: "a", to: "a" });
  expect(added?.id).not.toBe("t1");
  await expect(node(page, "a").locator(".source")).not.toHaveClass(/\bconnectable\b/);
  finishStart();
  await expect(page.getByRole("button", { name: "Zastaviť" })).toBeVisible();
});

test("rejects a bend whose adjoining segments pass through a third state", async ({ page }) => {
  const server = await openGraph(page);
  server.graph.states = [
    initialGraph.states[0],
    { ...initialGraph.states[1], x: 480 },
    { id: "c", exercise_id: "one", label: "Prekážka", x: 245, y: 72 },
  ];
  await page.reload();
  await node(page, "c").waitFor();
  await page.getByRole("button", { name: "Prispôsobiť graf" }).click();
  await page.getByText("Vpred", { exact: true }).click();

  const initial = await segmentPoint(page, "t1", 0, 0.3);
  const obstacle = (await node(page, "c").boundingBox())!;
  const path = page.getByTestId("rf__edge-t1").locator(".react-flow__edge-path");
  await page.mouse.move(initial.screenX, initial.screenY);
  await page.mouse.down();
  await page.mouse.move(initial.screenX, obstacle.y + obstacle.height + 35, { steps: 12 });
  await expect(path).toHaveAttribute("style", /stroke-dasharray/);
  await page.mouse.up();
  await expect(page.getByText("Prechod nesmie prechádzať cez stav.", { exact: true })).toBeVisible();
  await expect(path).toHaveAttribute("d", /^M[^L]+L[^LQC]+$/);
  expect(server.saves).toBe(0);
});

test("does not signal a displayed transition whose destination differs from the active run", async ({ page }) => {
  await openGraph(page);
  const oldTransition = { ...initialGraph.transitions[0], to: "a" };
  const run = {
    run_id: "stale-run", choreography_id: "test-graph", state_id: "a", status: "waiting",
    outgoing_transitions: [oldTransition], error: null,
  };
  await page.route("**/run/current", (route) => route.fulfill({ json: run }));
  await page.route("**/run/stale-run", (route) => route.fulfill({ json: run }));
  await page.route("**/run/stale-run/signal", (route) => route.fulfill({ status: 409, json: { error: "Unexpected signal" } }));

  await page.reload();
  await expect(page.getByRole("button", { name: "Zastaviť" })).toBeVisible();
  const edgePath = page.getByTestId("rf__edge-t1").locator(".react-flow__edge-path");
  await expect(edgePath).toHaveAttribute("style", /opacity: 0.38/);
  const unexpected = page.waitForRequest("**/run/stale-run/signal", { timeout: 500 }).catch(() => null);
  await page.locator('[data-transition-label][title="Vpred"]').click();
  expect(await unexpected).toBeNull();
});

test("uses maxGraph by default and saves a dragged state and a state deletion", async ({ page }) => {
  const server = await openGraph(page, "maxgraph");
  const canvas = page.locator("[data-maxgraph-canvas]");
  const state = canvas.getByText("Oddych", { exact: true });
  const point = (await state.boundingBox())!;
  const x = point.x + point.width / 2;
  const y = point.y + point.height / 2;
  await page.mouse.move(x, y);
  await page.mouse.down();
  await page.mouse.move(x + 25, y + 80, { steps: 10 });
  await expect.poll(async () => (await state.boundingBox())!.y).toBeGreaterThan(point.y + 55);
  expect(server.saves).toBe(0);
  await page.mouse.up();
  await expect.poll(() => server.graph.states[1].y).toBeGreaterThan(50);
  await state.click();
  await expect(page.getByRole("textbox", { name: "Názov stavu" })).toHaveValue("Oddych");
  await page.keyboard.press("Backspace");
  const confirmation = page.getByRole("alertdialog");
  await expect(confirmation).toBeVisible();
  await confirmation.getByRole("button", { name: "Odstrániť", exact: true }).click();
  await expect.poll(() => server.graph.states.length).toBe(1);
  expect(server.graph.transitions).toEqual([]);
  await page.reload();
  await expect(canvas.getByText("Oddych", { exact: true })).toHaveCount(0);
});

test("creates a named transition from maxGraph's connection handle", async ({ page }) => {
  const server = await openGraph(page, "maxgraph");
  const canvas = page.locator("[data-maxgraph-canvas]");
  const source = canvas.getByText(/Rozcvička/);
  const target = canvas.getByText("Oddych", { exact: true });
  await source.hover();
  const handle = canvas.locator('svg image, img').first();
  await expect(handle).toBeVisible();
  const start = (await handle.boundingBox())!;
  const end = (await target.boundingBox())!;
  await page.mouse.move(start.x + start.width / 2, start.y + start.height / 2);
  await page.mouse.down();
  await page.mouse.move(end.x + end.width / 2, end.y + end.height / 2, { steps: 14 });
  await page.mouse.up();
  const dialog = page.getByRole("dialog");
  await dialog.getByRole("textbox", { name: "Názov prechodu" }).fill("Spojenie maxGraph");
  await dialog.getByRole("button", { name: "Pridať", exact: true }).click();
  await expect.poll(() => server.graph.transitions.at(-1)).toMatchObject({
    from: "a", to: "b", label: "Spojenie maxGraph",
  });
  await canvas.getByText("Spojenie maxGraph", { exact: true }).click();
  const rename = page.getByRole("textbox", { name: "Názov prechodu" });
  await rename.fill("Premenovaný prechod");
  await rename.press("Enter");
  await expect.poll(() => server.graph.transitions.at(-1)?.label).toBe("Premenovaný prechod");
  await page.reload();
  await canvas.getByText("Premenovaný prechod", { exact: true }).click();
  await page.keyboard.press("Delete");
  await expect.poll(() => server.graph.transitions).toEqual(initialGraph.transitions);
});

test("persists a bend dragged from a maxGraph segment and removes it by right click", async ({ page }) => {
  const server = await openGraph(page, "maxgraph");
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  page.on("console", (message) => { if (message.type() === "error") errors.push(message.text()); });
  page.on("requestfailed", (request) => errors.push(request.url()));
  const canvas = page.locator("[data-maxgraph-canvas]");
  const label = canvas.getByText("Vpred", { exact: true });
  await label.click();
  const box = (await label.boundingBox())!;
  const x = box.x - 26;
  const y = box.y + box.height / 2;
  await page.mouse.move(x, y);
  await page.mouse.down();
  await page.mouse.move(x, y + 34, { steps: 10 });
  await page.mouse.up();
  const bends = () => (server.graph.transitions[0] as { bend_points?: unknown[] }).bend_points;
  await expect.poll(bends).toHaveLength(1);
  const saved = structuredClone(bends());
  await page.reload();
  await label.click();
  const point = canvas.locator("ellipse").filter({ visible: true });
  const centers = await point.evaluateAll((elements) => elements.map((element) => {
    const rect = element.getBoundingClientRect();
    return { x: rect.x + rect.width / 2, y: rect.y + rect.height / 2 };
  }));
  expect(bends()).toEqual(saved);
  // The actual bend is the lowest selected handle. The virtual handles sit at segment midpoints.
  const bend = centers.sort((a, b) => b.y - a.y)[0];
  expect(bend).toBeDefined();
  await page.mouse.click(bend.x, bend.y, { button: "right" });
  await expect.poll(() => bends()?.length ?? 0).toBe(0);
  expect(errors).toEqual([]);
});

test("keeps the maxGraph editor read-only during a run and signals the active transition", async ({ page }) => {
  const server = await openGraph(page, "maxgraph");
  const run = {
    run_id: "max-run", choreography_id: "test-graph", state_id: "a", status: "waiting",
    outgoing_transitions: [initialGraph.transitions[0]], error: null,
  };
  await page.route("**/choreography/test-graph/run", (route) => route.fulfill({ json: run }));
  await page.route("**/run/max-run", (route) => route.fulfill({ json: run }));
  await page.route("**/run/max-run/signal", (route) => route.fulfill({ json: run }));
  await page.getByRole("button", { name: "Spustiť" }).click();
  await expect(page.getByRole("button", { name: "Zastaviť" })).toBeVisible();
  const canvas = page.locator("[data-maxgraph-canvas]");
  await canvas.focus();
  await page.keyboard.press("Backspace");
  await expect(canvas.getByText("Zopakovať", { exact: true })).toBeVisible();
  const signal = page.waitForRequest("**/run/max-run/signal");
  await canvas.getByText("Vpred", { exact: true }).click();
  expect((await signal).postDataJSON()).toEqual({ transition_id: "t1" });
  await expect(page.getByRole("textbox", { name: "Názov prechodu" })).toHaveCount(0);
  expect(server.saves).toBe(0);
});

test("changes the initial state in maxGraph and restores it after a failed save", async ({ page }) => {
  const server = await openGraph(page, "maxgraph");
  const canvas = page.locator("[data-maxgraph-canvas]");
  await canvas.getByText("Oddych", { exact: true }).click();
  await page.getByRole("button", { name: "Nastaviť ako počiatočný" }).click();
  await expect.poll(() => server.graph.initial_state).toBe("b");
  await expect(canvas.getByText(/⌂.*Oddych/)).toBeVisible();

  server.failNext = true;
  await canvas.getByText("Rozcvička", { exact: true }).click();
  await page.getByRole("button", { name: "Nastaviť ako počiatočný" }).click();
  await expect(page.getByText(/Test save failure/)).toBeVisible();
  await expect(canvas.getByText(/⌂.*Oddych/)).toBeVisible();
  expect(server.graph.initial_state).toBe("b");
});
