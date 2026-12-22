/*
 * Meridian's Polaris fill button.
 *
 * Loaded by a bookmark, into Replicon's own timesheet page, so that every
 * call to Replicon is made by Replicon's page with Replicon's session -
 * Meridian never sees a Replicon credential, and Replicon's page sees only
 * the button's own key, which opens nothing but the two fill endpoints.
 *
 * What it does, in order: reads the week Replicon holds, asks Meridian for a
 * plan, shows it, and only when the plan is confirmed writes the cells one at
 * a time. It never submits the timesheet; that stays a person's decision.
 */
(() => {
    "use strict";

    const me = document.currentScript;
    const KEY = me && me.dataset.key;
    const MERIDIAN =
        (me && me.dataset.origin) ||
        (me && me.src ? new URL(me.src).origin : "");

    // The key is not left lying in Replicon's page any longer than it takes
    // to read it.
    if (me) {
        me.remove();
    }

    const STORE = "meridian.polaris.";
    const ACCENT = "#f0834a";

    const existing = document.getElementById("meridian-polaris-fill");

    if (existing) {
        existing.remove();
    }

    /* ---------------- the panel ---------------- */

    const host = document.createElement("div");
    host.id = "meridian-polaris-fill";
    host.style.cssText =
        "position:fixed;top:16px;right:16px;bottom:16px;z-index:2147483647;width:min(460px,calc(100vw - 32px));";
    // A shadow root keeps Replicon's styles off the panel and the panel's off
    // Replicon. It is left open: closing it hides nothing from a page that
    // wants to look, and an open one can be tested.
    const root = host.attachShadow({ mode: "open" });

    root.innerHTML = `
<style>
  :host { all: initial; }
  * { box-sizing: border-box; }
  .panel { height: 100%; display: flex; flex-direction: column; background: #101113; color: #e7e7ea;
    font: 13px/1.45 system-ui, -apple-system, "Segoe UI", Roboto, sans-serif; border: 1px solid #26282c;
    border-radius: 14px; box-shadow: 0 20px 60px rgba(0,0,0,.45); overflow: hidden; }
  header { display: flex; align-items: center; gap: 8px; padding: 14px 16px; border-bottom: 1px solid #222428; }
  header h1 { font-size: 14px; font-weight: 600; margin: 0; flex: 1; }
  header .dot { width: 8px; height: 8px; border-radius: 50%; background: ${ACCENT}; }
  button { font: inherit; color: inherit; background: #1b1d20; border: 1px solid #2c2f34; border-radius: 8px;
    padding: 6px 10px; cursor: pointer; }
  button:hover:not(:disabled) { background: #24272b; }
  button:disabled { opacity: .5; cursor: default; }
  button.primary { background: ${ACCENT}; border-color: ${ACCENT}; color: #1a0f08; font-weight: 600; }
  button.primary:hover:not(:disabled) { filter: brightness(1.08); background: ${ACCENT}; }
  button.icon { padding: 4px 8px; }
  .week { display: flex; align-items: center; gap: 6px; padding: 10px 16px; border-bottom: 1px solid #222428; color: #a9abb2; }
  .week span { flex: 1; text-align: center; color: #e7e7ea; font-weight: 500; }
  main { flex: 1; overflow: auto; padding: 12px 16px 16px; }
  footer { padding: 12px 16px; border-top: 1px solid #222428; display: flex; flex-direction: column; gap: 8px; }
  footer .row { display: flex; gap: 8px; }
  footer .row button { flex: 1; }
  .muted { color: #8d9098; }
  .small { font-size: 12px; }
  .note { padding: 10px 12px; border-radius: 10px; background: #17191c; border: 1px solid #25282c; margin: 0 0 12px; }
  .note.warn { border-color: #5a3b22; background: #21170f; }
  .note.bad { border-color: #5c2626; background: #211012; }
  .note.good { border-color: #23492f; background: #0f1d14; }
  h2 { font-size: 11px; text-transform: uppercase; letter-spacing: .06em; color: #8d9098; margin: 16px 0 6px; font-weight: 600; }
  h2:first-child { margin-top: 0; }
  .day { margin: 10px 0 4px; font-weight: 600; color: #cfd0d4; }
  .cell { padding: 8px 10px; border-radius: 10px; background: #16181b; border: 1px solid #222428; margin-bottom: 6px; }
  .cell .top { display: flex; gap: 8px; align-items: baseline; }
  .cell .what { flex: 1; min-width: 0; }
  .cell .label { font-weight: 500; }
  .cell .hours { font-variant-numeric: tabular-nums; font-weight: 600; white-space: nowrap; }
  .cell .hours s { color: #8d9098; font-weight: 400; margin-right: 4px; }
  .tag { display: inline-block; font-size: 11px; padding: 0 6px; border-radius: 999px; border: 1px solid #2f3237; color: #b6b8be; margin-left: 4px; }
  .tag.new { border-color: #5a3b22; color: ${ACCENT}; }
  .tag.replace { border-color: #5c2626; color: #f08b8b; }
  .comment { margin-top: 4px; color: #9a9da5; font-size: 12px; white-space: pre-wrap; max-height: 3.2em; overflow: hidden; }
  .cell.open .comment { max-height: none; }
  .cell.ok { opacity: .55; }
  .cell.fail { border-color: #5c2626; }
  .cell.done { border-color: #23492f; }
  details { margin-top: 4px; }
  summary { cursor: pointer; color: #a9abb2; }
  ul { margin: 4px 0 0; padding-left: 18px; }
  label { display: block; margin: 8px 0 4px; }
  input { font: inherit; color: inherit; background: #0b0c0d; border: 1px solid #2c2f34; border-radius: 8px; padding: 7px 9px; width: 100%; }
  code, pre { font: 12px ui-monospace, SFMono-Regular, Menlo, Consolas, monospace; }
  pre { white-space: pre-wrap; word-break: break-all; background: #0b0c0d; border: 1px solid #222428; border-radius: 8px; padding: 8px; max-height: 200px; overflow: auto; }
</style>
<div class="panel">
  <header><span class="dot"></span><h1>Fill from Meridian</h1><button class="icon" data-close title="Close">✕</button></header>
  <div class="week" hidden><button class="icon" data-prev title="Previous week">‹</button><span></span><button class="icon" data-next title="Next week">›</button></div>
  <main></main>
  <footer hidden></footer>
</div>`;

    const $ = (selector) => root.querySelector(selector);
    const main = $("main");
    const footer = $("footer");
    const weekBar = $(".week");

    $("[data-close]").addEventListener("click", () => host.remove());
    document.documentElement.appendChild(host);

    function el(tag, props, ...children) {
        const node = document.createElement(tag);

        for (const [name, value] of Object.entries(props || {})) {
            if (name === "class") node.className = value;
            else if (name === "text") node.textContent = value;
            else if (name.startsWith("on")) node.addEventListener(name.slice(2), value);
            else if (value !== undefined && value !== null && value !== false)
                node.setAttribute(name, value === true ? "" : value);
        }

        for (const child of children.flat()) {
            if (child === null || child === undefined || child === false) continue;
            node.append(child instanceof Node ? child : document.createTextNode(String(child)));
        }

        return node;
    }

    function show(...nodes) {
        main.replaceChildren(...nodes);
    }

    function setFooter(...nodes) {
        footer.hidden = nodes.length === 0;
        footer.replaceChildren(...nodes);
    }

    function note(kind, ...children) {
        return el("div", { class: `note ${kind || ""}` }, ...children);
    }

    /** What went wrong, in a form worth pasting to whoever looks at it next. */
    function failure(title, detail) {
        const text = JSON.stringify(detail, null, 2);

        setFooter();
        show(
            note("bad", el("strong", { text: title })),
            el("details", {},
                el("summary", { text: "Details" }),
                el("pre", { text }),
                el("button", {
                    text: "Copy details",
                    onclick: (event) => {
                        navigator.clipboard.writeText(text).then(() => {
                            event.target.textContent = "Copied";
                        });
                    },
                }),
            ),
        );
    }

    /* ---------------- dates ---------------- */

    const DAY = /(\d{4}-\d{2}-\d{2})/;

    function ymd(date) {
        return date.toISOString().slice(0, 10);
    }

    function addDays(day, count) {
        const date = new Date(`${day}T00:00:00Z`);
        date.setUTCDate(date.getUTCDate() + count);
        return ymd(date);
    }

    /** Polaris weeks run Saturday to Friday. */
    function saturdayOf(day) {
        const date = new Date(`${day}T00:00:00Z`);
        return addDays(day, -((date.getUTCDay() + 1) % 7));
    }

    function today() {
        const now = new Date();
        return [
            now.getFullYear(),
            String(now.getMonth() + 1).padStart(2, "0"),
            String(now.getDate()).padStart(2, "0"),
        ].join("-");
    }

    function asDate(day) {
        const [year, month, date] = day.split("-").map(Number);
        return { year, month, day: date };
    }

    const dayLabel = new Intl.DateTimeFormat(undefined, {
        weekday: "short",
        day: "numeric",
        month: "short",
        timeZone: "UTC",
    });

    function nameDay(day) {
        return dayLabel.format(new Date(`${day}T00:00:00Z`));
    }

    function hours(minutes) {
        return `${(minutes / 60).toFixed(2)} h`;
    }

    /* ---------------- where we are ---------------- */

    if (!KEY || !MERIDIAN) {
        failure("This button is incomplete. Make a new one in Meridian's settings.", {
            hasKey: Boolean(KEY),
            meridian: MERIDIAN,
        });
        return;
    }

    if (!/(^|\.)replicon\.com$/.test(location.hostname)) {
        show(note("warn", "Open your timesheet in Polaris, then press the button there."));
        return;
    }

    /*
     * Polaris draws the timesheet inside a frame from another of Replicon's
     * hosts - the outer page is psa-na9, the timesheet na9 - and only the
     * inner host answers the timesheet's own calls. A button pressed on the
     * outer page can't reach into the frame, so it offers to open the frame
     * on its own, where the button works.
     */
    const onOuterPage = /^psa-/.test(location.hostname);

    function timesheetFrame() {
        for (const frame of document.querySelectorAll("iframe")) {
            let url;
            try {
                url = new URL(frame.src, location.href);
            } catch {
                continue;
            }
            if (url.hostname !== location.hostname && /\.replicon\.com$/.test(url.hostname) && /timesheet/i.test(url.pathname)) {
                return url;
            }
        }
        return null;
    }

    /* ---------------- who ---------------- */

    const USER = /urn:replicon-tenant:([a-z0-9-]+):user:(\d+)/g;

    /** The person this page belongs to, as best the page itself says. */
    function findUser() {
        const remembered = localStorage.getItem(`${STORE}user`);
        if (remembered) return remembered;

        const counts = new Map();
        const scan = (text) => {
            for (const match of String(text || "").matchAll(USER)) {
                counts.set(match[0], (counts.get(match[0]) || 0) + 1);
            }
        };

        scan(document.documentElement.outerHTML);
        for (const storage of [localStorage, sessionStorage]) {
            try {
                for (let i = 0; i < storage.length; i += 1) scan(storage.getItem(storage.key(i)));
            } catch {
                /* storage can be off-limits; it's only a hint */
            }
        }

        let best = null;
        for (const [uri, count] of counts) {
            if (!best || count > counts.get(best)) best = uri;
        }
        return best;
    }

    function findTenant() {
        const match = /urn:replicon-tenant:([a-z0-9-]+):/.exec(document.documentElement.outerHTML);
        return match ? match[1] : null;
    }

    function askForUser(reason) {
        const tenant = findTenant();
        const input = el("input", {
            placeholder: tenant ? "e.g. 1234" : "urn:replicon-tenant:…:user:1234",
            inputmode: tenant ? "numeric" : null,
        });
        const save = () => {
            const value = input.value.trim();
            const uri = /^\d+$/.test(value) && tenant ? `urn:replicon-tenant:${tenant}:user:${value}` : value;
            if (!/^urn:replicon-tenant:[a-z0-9-]+:user:\d+$/.test(uri)) {
                input.focus();
                return;
            }
            localStorage.setItem(`${STORE}user`, uri);
            run(state.week);
        };
        input.addEventListener("keydown", (event) => event.key === "Enter" && save());

        setFooter(el("div", { class: "row" }, el("button", { class: "primary", text: "Use this", onclick: save })));
        show(
            note("warn", reason || "Meridian couldn't tell from this page whose timesheet it is."),
            el("label", { text: tenant ? "Your Replicon user number" : "Your Replicon user" }),
            input,
            el("p", { class: "muted small" },
                "It's the number at the end of the user in any of the timesheet's own requests - ",
                el("code", { text: "…:user:1234" }),
                " in DevTools' Network tab. It's remembered on this computer.",
            ),
        );
        input.focus();
    }

    /* ---------------- Replicon ---------------- */

    async function replicon(service, body) {
        const url = `/services/${service}`;
        let response;
        try {
            response = await fetch(url, {
                method: "POST",
                credentials: "same-origin",
                headers: {
                    Accept: "application/json",
                    "Content-Type": "application/json; charset=UTF-8",
                    "X-Requested-With": "XMLHttpRequest",
                },
                body: JSON.stringify(body),
            });
        } catch (error) {
            throw Object.assign(new Error("Polaris didn't answer."), { detail: { url, error: String(error) } });
        }

        const text = await response.text();
        let json = null;
        try {
            json = JSON.parse(text);
        } catch {
            /* reported below */
        }

        if (!response.ok || !json || !("d" in json)) {
            throw Object.assign(new Error(`Polaris answered ${response.status}.`), {
                detail: { url, status: response.status, body: text.slice(0, 600) },
            });
        }

        return json.d;
    }

    async function meridian(path, body) {
        const url = `${MERIDIAN}${path}`;
        let response;
        try {
            response = await fetch(url, {
                method: "POST",
                mode: "cors",
                credentials: "omit",
                headers: { Authorization: `Bearer ${KEY}`, "Content-Type": "application/json" },
                body: JSON.stringify(body),
            });
        } catch (error) {
            throw Object.assign(
                new Error("Couldn't reach Meridian from this page. Polaris may be blocking it."),
                { detail: { url, error: String(error) } },
            );
        }

        const json = await response.json().catch(() => null);

        if (!response.ok) {
            throw Object.assign(new Error((json && json.error) || `Meridian answered ${response.status}.`), {
                detail: { url, status: response.status },
            });
        }

        return json;
    }

    function ticketFieldIn(groups) {
        for (const group of groups || []) {
            for (const field of group.extensionFieldValues || []) {
                const definition = field.definition || {};
                if (definition.slug === "ticket" || /ticket/i.test(definition.displayText || "")) {
                    const match = /object-extension-tag-definition:([^:]+)$/.exec(definition.uri || "");
                    if (match) return match[1];
                }
            }
        }
        return null;
    }

    /* ---------------- the plan ---------------- */

    const state = { week: null, user: null, plan: null, owner: null };

    function cellView(item, extra) {
        const label = [item.task.label, item.ticket ? `#${item.ticket}` : null].filter(Boolean).join(" · ");
        const where = [item.task.clientName, item.task.projectName].filter(Boolean).join(" · ");
        const node = el("div", { class: `cell ${extra || ""}` },
            el("div", { class: "top" },
                el("div", { class: "what" },
                    el("span", { class: "label", text: label }),
                    item.billable ? el("span", { class: "tag", text: "billable" }) : el("span", { class: "tag", text: "non-billable" }),
                    item.kind === "replace" ? el("span", { class: "tag replace", text: "replaces" }) : null,
                    item.newRow ? el("span", { class: "tag new", text: "new row" }) : null,
                    el("div", { class: "muted small", text: where }),
                ),
                el("div", { class: "hours" },
                    item.previous ? el("s", { text: hours(item.previous.minutes) }) : null,
                    hours(item.minutes),
                ),
            ),
            item.comment ? el("div", { class: "comment", text: item.comment }) : null,
        );
        if (item.comment) node.addEventListener("click", () => node.classList.toggle("open"));
        return node;
    }

    function byDay(items, render) {
        const out = [];
        let last = null;
        for (const item of [...items].sort((a, b) => a.day.localeCompare(b.day))) {
            if (item.day !== last) {
                out.push(el("div", { class: "day", text: nameDay(item.day) }));
                last = item.day;
            }
            out.push(render(item));
        }
        return out;
    }

    function renderPlan() {
        const plan = state.plan;
        const nodes = [];

        if (state.owner) {
            nodes.push(el("p", { class: "muted small" }, "Timesheet of ", el("strong", { text: state.owner })));
        }

        if (plan.blocked) {
            nodes.push(note("bad", plan.blocked));
        }

        const tracked = plan.minutes.tracked;
        const placed = plan.minutes.placed;

        if (!plan.blocked) {
            if (tracked === 0) {
                nodes.push(note("", "Meridian has no time tracked in this week."));
            } else if (plan.actions.length === 0 && plan.problems.length === 0) {
                nodes.push(note("good", `Polaris already has all ${hours(tracked)} of this week. Nothing to write.`));
            } else if (plan.actions.length === 0) {
                nodes.push(note("warn",
                    el("strong", { text: "Nothing new to write" }),
                    el("div", { class: "small muted", text: `Polaris has ${hours(placed)} of the ${hours(tracked)} Meridian tracked. The rest needs you first.` }),
                ));
            } else {
                nodes.push(note(placed === tracked ? "good" : "warn",
                    el("strong", { text: `${plan.actions.length} cell${plan.actions.length === 1 ? "" : "s"} to write` }),
                    el("div", { class: "small muted", text: `Polaris will hold ${hours(placed)} of the ${hours(tracked)} Meridian tracked.` }),
                ));
            }
        }

        if (plan.problems.length) {
            nodes.push(el("h2", { text: `Needs you first · ${plan.problems.length}` }));
            for (const problem of plan.problems) {
                nodes.push(el("div", { class: "cell fail" },
                    el("div", { class: "top" },
                        el("div", { class: "what" }, el("span", { class: "label", text: problem.label })),
                        el("div", { class: "hours", text: hours(problem.minutes) }),
                    ),
                    el("div", { class: "small", text: problem.reason }),
                    problem.candidates.length
                        ? el("ul", { class: "small muted" }, problem.candidates.map((c) => el("li", { text: c })))
                        : null,
                ));
            }
        }

        if (plan.actions.length && !plan.blocked) {
            nodes.push(el("h2", { text: "To write" }));
            nodes.push(...byDay(plan.actions, (action) => {
                const node = cellView(action);
                action.node = node;
                return node;
            }));
        }

        if (plan.unchanged.length) {
            nodes.push(el("details", {},
                el("summary", { text: `Already right in Polaris · ${plan.unchanged.length}` }),
                ...byDay(plan.unchanged, (item) => cellView(item, "ok")),
            ));
        }

        if (plan.kept.length) {
            nodes.push(el("details", {},
                el("summary", { text: `In Polaris, not in Meridian - left as it is · ${plan.kept.length}` }),
                ...byDay(plan.kept, (item) => cellView(item, "ok")),
            ));
        }

        show(...nodes);

        const write = el("button", {
            class: "primary",
            text: plan.actions.length ? `Write ${plan.actions.length} cell${plan.actions.length === 1 ? "" : "s"} to Polaris` : "Nothing to write",
            disabled: plan.blocked || plan.actions.length === 0,
            onclick: () => apply(write),
        });

        setFooter(
            el("div", { class: "row" }, write),
            el("div", { class: "muted small", text: "Nothing is submitted. You still review and submit the timesheet in Polaris yourself." }),
        );
    }

    const PUT = "TimeEntryRevisionGroupService1.svc/PutTimeEntryRevisionGroup";

    /**
     * Saves one cell.
     *
     * A new cell goes without an id, for Replicon to issue one - it refuses
     * ids it didn't make. Should it want the target left out altogether
     * instead, that is tried once: a refused save saved nothing, so trying
     * again can't make a second cell.
     */
    async function save(action) {
        try {
            return await replicon(PUT, action.body);
        } catch (error) {
            if (action.kind !== "add" || !error.detail || error.detail.status !== 400) throw error;

            const retry = JSON.parse(JSON.stringify(action.body));
            retry.timeEntryRevisionGroup.target = null;

            try {
                return await replicon(PUT, retry);
            } catch (second) {
                if (second.detail) second.detail.firstTry = error.detail.body;
                throw second;
            }
        }
    }

    async function apply(button) {
        const plan = state.plan;
        button.disabled = true;
        weekBar.querySelectorAll("button").forEach((b) => (b.disabled = true));

        const saved = [];
        const failed = [];

        for (let i = 0; i < plan.actions.length; i += 1) {
            const action = plan.actions[i];
            button.textContent = `Writing ${i + 1} of ${plan.actions.length}…`;
            try {
                const result = await save(action);
                if (!result || !result.uri) throw Object.assign(new Error("Polaris didn't say it was saved."), { detail: { result } });
                saved.push(action);
                if (action.node) action.node.classList.add("done");
            } catch (error) {
                failed.push({ action, error });
                if (action.node) action.node.classList.add("fail");
            }
        }

        const marks = [
            ...saved.flatMap((action) => action.marks),
            ...plan.unchanged.flatMap((item) => item.marks),
        ];

        let markError = null;
        if (marks.length) {
            try {
                await meridian("/api/polaris/entered", { marks });
            } catch (error) {
                markError = error;
            }
        }

        if (failed.length === 0 && !markError) {
            setFooter();
            show(note("good", el("strong", { text: `Written: ${saved.length} cell${saved.length === 1 ? "" : "s"}.` }),
                el("div", { class: "small", text: "Reloading Polaris so you can check them…" })));
            setTimeout(() => location.reload(), 1200);
            return;
        }

        const detail = failed.map(({ action, error }) => ({
            day: action.day,
            task: action.task.label,
            ticket: action.ticket,
            error: error.message,
            ...(error.detail || {}),
        }));

        show(
            note("bad",
                el("strong", { text: `${saved.length} written, ${failed.length} not.` }),
                markError ? el("div", { class: "small", text: `Meridian wasn't told: ${markError.message}` }) : null,
            ),
            ...(failed.length
                ? [el("details", { open: true },
                      el("summary", { text: "What Polaris said" }),
                      el("pre", { text: JSON.stringify(detail, null, 2) }),
                      el("button", { text: "Copy details", onclick: (e) => navigator.clipboard.writeText(JSON.stringify(detail, null, 2)).then(() => (e.target.textContent = "Copied")) }),
                  )]
                : []),
        );
        setFooter(el("div", { class: "row" }, el("button", { text: "Reload Polaris", onclick: () => location.reload() })));
    }

    /* ---------------- one run ---------------- */

    async function run(week) {
        state.week = week;
        weekBar.hidden = false;
        weekBar.querySelector("span").textContent = `${nameDay(week)} – ${nameDay(addDays(week, 6))}`;
        weekBar.querySelectorAll("button").forEach((b) => (b.disabled = false));
        setFooter();
        show(el("p", { class: "muted", text: "Reading this week from Polaris…" }));

        const user = findUser();
        if (!user) {
            askForUser();
            return;
        }
        state.user = user;

        try {
            const groups = await replicon("TimeEntryRevisionGroupService1.svc/GetTimeEntryRevisionGroupsForUserAndDateRange", {
                user: { uri: user },
                dateRange: { startDate: asDate(week), endDate: asDate(addDays(week, 6)) },
                asOf: null,
            });

            const owner = (groups || []).find((g) => g && g.user && g.user.uri === user);
            state.owner = owner ? owner.user.displayText : null;

            const ticketField = ticketFieldIn(groups);
            if (ticketField) localStorage.setItem(`${STORE}ticketField`, ticketField);

            const taskUris = [...new Set((groups || []).flatMap((group) =>
                (group.customMetadata || [])
                    .filter((item) => /:task$/.test(item.keyUri || ""))
                    .map((item) => item.value && item.value.uri)
                    .filter(Boolean),
            ))];

            const tasks = taskUris.length
                ? await replicon("TaskSelectorService1.svc/BulkGetProjectOrTaskDetails", { projectOrTaskUris: taskUris })
                : [];

            show(el("p", { class: "muted", text: "Asking Meridian what goes where…" }));

            state.plan = await meridian("/api/polaris/plan", {
                user,
                weekStart: week,
                timeZone: Intl.DateTimeFormat().resolvedOptions().timeZone,
                groups,
                tasks,
                ticketFieldId: localStorage.getItem(`${STORE}ticketField`),
            });

            if ((groups || []).length === 0 && state.plan.problems.length) {
                state.plan.problems.unshift({
                    label: "This week is empty in Polaris",
                    reason: "Copy last week's timesheet first - that's what puts your rows on it - then press the button again.",
                    minutes: 0,
                    candidates: [],
                });
            }

            renderPlan();
        } catch (error) {
            // A user Polaris won't show is the wrong user, whether it was
            // found on the page or typed in; ask again rather than repeat it.
            if (error.detail && (error.detail.status === 403 || error.detail.status === 404) && /GetTimeEntryRevisionGroups/.test(error.detail.url || "")) {
                localStorage.removeItem(`${STORE}user`);
                askForUser("Polaris wouldn't show this week for that user.");
                return;
            }
            failure(error.message, error.detail || { error: String(error) });
        }
    }

    $("[data-prev]").addEventListener("click", () => run(addDays(state.week, -7)));
    $("[data-next]").addEventListener("click", () => run(addDays(state.week, 7)));

    (async () => {
        const fromPage = DAY.exec(location.pathname) || DAY.exec(location.hash);
        let week = saturdayOf(fromPage ? fromPage[1] : today());

        if (onOuterPage) {
            const frame = timesheetFrame();
            const inFrame = frame && DAY.exec(frame.pathname);
            if (inFrame) week = saturdayOf(inFrame[1]);

            setFooter(
                frame
                    ? el("div", { class: "row" }, el("button", { class: "primary", text: "Open the timesheet on its own", onclick: () => (location.href = frame.href) }))
                    : null,
            );
            show(
                note("warn",
                    el("strong", { text: "Polaris keeps the timesheet in a frame this button can't reach into." }),
                    el("div", { class: "small", text: frame
                        ? "Open it on its own page, then press the button again there. Bookmark that page and you can skip this step next time."
                        : "Open your timesheet, then press the button again." }),
                ),
            );
            return;
        }

        run(week);
    })();
})();
