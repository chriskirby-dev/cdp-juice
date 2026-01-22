// Simple frontend for CDP Automation control panel
(function () {
    const listEl = document.getElementById("list");
    const formEl = document.getElementById("form");
    const saveBtn = document.getElementById("saveWorkflow");
    const runBtn = document.getElementById("runWorkflow");
    const recBtn = document.getElementById("startRec");
    const clearBtn = document.getElementById("clearWorkflow");
    const container = document.getElementById("container");
    const listCol = document.getElementById("list-col");
    const workflowNameInput = document.getElementById("workflowName");
    const workflowSelector = document.getElementById("workflowSelector");
    const loadWorkflowBtn = document.getElementById("loadWorkflowBtn");

    let workflow = { name: "unsaved", steps: [] };
    let activeIndex = 0;
    let availableActions = [];
    let availableWorkflows = [];
    let _recSession = null;

    // Data context state for right-click menu
    let availableDataSources = [];
    let dataContextCache = {}; // Cache queried data structure

    // State persistence
    const STATE_KEY = "cdp-automation-state";
    function saveState() {
        const state = {
            activeTab: document.querySelector(".tab.active")?.dataset.tab || "automation",
            selectedDataSource: selectedDataSource?.name || null,
            selectedWorkflow: workflow.name !== "unsaved" ? workflow.name : null
        };
        localStorage.setItem(STATE_KEY, JSON.stringify(state));
    }
    function loadState() {
        try {
            const saved = localStorage.getItem(STATE_KEY);
            return saved ? JSON.parse(saved) : {};
        } catch (e) {
            return {};
        }
    }
    function restoreState() {
        const state = loadState();

        // Restore active tab
        if (state.activeTab) {
            const tab = document.querySelector(`.tab[data-tab="${state.activeTab}"]`);
            if (tab) {
                tab.click();
            }
        }

        // Restore selected workflow (after workflows are loaded)
        if (state.selectedWorkflow) {
            setTimeout(() => {
                const option = Array.from(workflowSelector.options).find((opt) => opt.value === state.selectedWorkflow);
                if (option) {
                    workflowSelector.value = state.selectedWorkflow;
                    loadWorkflowBtn.click();
                }
            }, 500);
        }

        // Restore selected data source (after data sources are loaded)
        if (state.selectedDataSource) {
            setTimeout(() => {
                const ds = dataSources.find((d) => d.name === state.selectedDataSource);
                if (ds) {
                    selectDataSource(state.selectedDataSource);
                }
            }, 500);
        }
    }

    const playhead = document.createElement("div");
    playhead.id = "playhead";
    playhead.style.position = "absolute";
    playhead.style.left = "0px";
    playhead.style.width = "40px";
    playhead.style.height = "36px";
    playhead.style.display = "flex";
    playhead.style.alignItems = "center";
    playhead.style.justifyContent = "center";
    playhead.style.transition = "top 120ms ease";
    playhead.style.cursor = "grab";
    playhead.style.zIndex = "50";
    playhead.style.userSelect = "none";
    playhead.innerHTML =
        '<div style="display:flex;align-items:center;justify-content:flex-end;width:100%;padding-right:6px"><div style="width:26px;height:26px;background:#fff;border:2px solid #1976d2;border-radius:6px;box-sizing:border-box"></div><div style="width:0;height:0;border-top:8px solid transparent;border-bottom:8px solid transparent;border-left:10px solid #1976d2;margin-left:-6px"></div></div>';
    container.style.position = "relative";
    container.appendChild(playhead);

    async function fetchWorkflowsList() {
        try {
            const r = await fetch("/api/workflows");
            const list = await r.json();
            availableWorkflows = list || [];
            updateWorkflowSelector();
            return list;
        } catch (e) {
            availableWorkflows = [];
            return [];
        }
    }

    function updateWorkflowSelector() {
        workflowSelector.innerHTML = '<option value="">-- Select a workflow --</option>';
        availableWorkflows.forEach((filename) => {
            const opt = document.createElement("option");
            opt.value = filename;
            // Display name without .json extension
            opt.textContent = filename.replace(/\.json$/i, "");
            workflowSelector.appendChild(opt);
        });
    }

    async function loadWorkflowByName(filename) {
        try {
            const r = await fetch(`/api/workflows/${encodeURIComponent(filename)}`);
            const wf = await r.json();
            workflow = wf;
            workflow.steps = workflow.steps || [];
            if (workflow.steps.length === 0) {
                workflow.steps.push({ action: "placeholder", params: { note: "no actions yet" } });
            }
            // Use displayName if available, otherwise use name without .json extension
            const displayName = workflow.displayName || (workflow.name || filename).replace(/\.json$/i, "");
            workflowNameInput.value = displayName;

            // Restore browser size settings if saved
            if (workflow.browserWidth) {
                document.getElementById("browserWidth").value = workflow.browserWidth;
            }
            if (workflow.browserHeight) {
                document.getElementById("browserHeight").value = workflow.browserHeight;
            }

            renderList();
            setActive(0);
            return wf;
        } catch (e) {
            alert("Failed to load workflow: " + filename);
            return null;
        }
    }

    function fetchWorkflow() {
        return fetch("/api/workflows")
            .then((r) => r.json())
            .then((list) => {
                if (!list || list.length === 0) return Promise.resolve(null);
                const file = list[0];
                return fetch(`/api/workflows/${encodeURIComponent(file)}`).then((r) => r.json());
            })
            .catch(() => null);
    }

    function renderList() {
        // Sync workflow display name from input
        if (workflowNameInput && workflowNameInput.value) {
            workflow.displayName = workflowNameInput.value.trim();
        }
        listEl.innerHTML = "";
        workflow.steps.forEach((s, i) => {
            const item = document.createElement("div");
            item.className = "action-item";
            item.dataset.index = i;
            item.style.paddingLeft = "12px";
            item.style.paddingRight = "12px";
            const label = s.label ? `<em>${s.label}</em> ` : "";
            const paramsJson = JSON.stringify(s.params || {});
            item.innerHTML = `<div><strong>${s.action}</strong> ${label}<small class="action-desc">${paramsJson}</small></div>`;
            item.addEventListener("click", (e) => setActive(i));

            // Try to get a server-side description for this action's params
            (async () => {
                try {
                    const resp = await fetch(`/api/actions/${encodeURIComponent(s.action)}/describe`, {
                        method: "POST",
                        headers: { "content-type": "application/json" },
                        body: JSON.stringify(s.params || {})
                    });
                    if (!resp.ok) return;
                    const j = await resp.json();
                    if (j && typeof j.text === "string" && j.text.length) {
                        const small = item.querySelector("small.action-desc");
                        if (small) small.textContent = j.text;
                    }
                } catch (e) {
                    // ignore; leave JSON as-is
                }
            })();

            const actionsWrap = document.createElement("div");
            actionsWrap.className = "item-actions";

            // Move Up button
            const upBtn = document.createElement("button");
            upBtn.textContent = "↑";
            upBtn.title = "Move up";
            upBtn.style.padding = "4px 8px";
            upBtn.style.minWidth = "32px";
            upBtn.disabled = i === 0;
            upBtn.onclick = (e) => {
                e.stopPropagation();
                if (i > 0) {
                    // Swap with previous item
                    [workflow.steps[i - 1], workflow.steps[i]] = [workflow.steps[i], workflow.steps[i - 1]];
                    renderList();
                    setActive(i - 1);
                }
            };

            // Move Down button
            const downBtn = document.createElement("button");
            downBtn.textContent = "↓";
            downBtn.title = "Move down";
            downBtn.style.padding = "4px 8px";
            downBtn.style.minWidth = "32px";
            downBtn.disabled = i === workflow.steps.length - 1;
            downBtn.onclick = (e) => {
                e.stopPropagation();
                if (i < workflow.steps.length - 1) {
                    // Swap with next item
                    [workflow.steps[i], workflow.steps[i + 1]] = [workflow.steps[i + 1], workflow.steps[i]];
                    renderList();
                    setActive(i + 1);
                }
            };

            const editBtn = document.createElement("button");
            editBtn.textContent = "Edit";
            editBtn.onclick = (e) => {
                e.stopPropagation();
                setActive(i);
                try {
                    openEditorFor(i, true);
                } catch (err) {
                    /* ignore */
                }
            };
            const delBtn = document.createElement("button");
            delBtn.textContent = "Delete";
            delBtn.onclick = (e) => {
                e.stopPropagation();
                workflow.steps.splice(i, 1);
                renderList();
                setActive(Math.max(0, i - 1));
            };
            actionsWrap.appendChild(upBtn);
            actionsWrap.appendChild(downBtn);
            actionsWrap.appendChild(editBtn);
            actionsWrap.appendChild(delBtn);
            item.appendChild(actionsWrap);
            listEl.appendChild(item);
        });
        // position playhead
        requestAnimationFrame(() => movePlayhead(activeIndex));
    }

    // Inline editor: replace list item with form inputs for quick edits
    async function openInlineEditor(index) {
        await ensureActionsLoaded();
        const step = workflow.steps[index];
        const item = listEl.querySelector(`.action-item[data-index="${index}"]`);
        if (!item) return;
        // hide existing content
        item.innerHTML = "";
        const form = document.createElement("div");
        form.style.padding = "8px";
        const title = document.createElement("div");
        title.innerHTML = `<strong>Edit ${step.action}</strong>`;
        form.appendChild(title);

        // params editor
        const paramsContainer = document.createElement("div");
        paramsContainer.style.marginTop = "6px";
        form.appendChild(paramsContainer);
        const paramsEditor = createParamsEditor(step.action, step.params || {}, paramsContainer);

        // label field
        const labelInput = document.createElement("input");
        labelInput.placeholder = "Label (optional)";
        labelInput.value = step.label || "";
        labelInput.style.width = "100%";
        labelInput.style.marginTop = "6px";
        form.appendChild(labelInput);

        const btnRow = document.createElement("div");
        btnRow.style.marginTop = "8px";
        const save = document.createElement("button");
        save.textContent = "Save";
        const cancel = document.createElement("button");
        cancel.textContent = "Cancel";
        cancel.style.marginLeft = "8px";
        btnRow.appendChild(save);
        btnRow.appendChild(cancel);
        form.appendChild(btnRow);

        item.appendChild(form);

        save.onclick = () => {
            try {
                const newParams = paramsEditor.collect();
                step.params = newParams;
                step.label = labelInput.value || undefined;
                renderList();
                setActive(index);
            } catch (e) {
                alert("Error saving parameters");
            }
        };
        cancel.onclick = () => {
            renderList();
        };
    }

    function renderToolbar() {
        const toolbarWrap = document.getElementById("list-toolbar");
        if (!toolbarWrap) return;
        toolbarWrap.style.display = activeIndex === null || activeIndex === undefined ? "none" : "block";
    }

    function movePlayhead(index) {
        const items = listEl.querySelectorAll(".action-item");
        if (!items || items.length === 0) {
            playhead.style.top = "8px";
            return;
        }
        const target = items[index] || items[items.length - 1];
        const containerRect = container.getBoundingClientRect();
        const targetRect = target.getBoundingClientRect();
        const top = targetRect.top - containerRect.top + targetRect.height / 2 - parseInt(playhead.style.height) / 2;
        playhead.style.top = top + "px";
    }

    function setActive(index) {
        activeIndex = index;
        const items = listEl.querySelectorAll(".action-item");
        items.forEach((it, i) => (it.style.background = i === index ? "#f0f8ff" : ""));
        movePlayhead(index);
        openEditorFor(index, false);
        renderToolbar();
    }

    function openEditorFor(index, editMode) {
        formEl.innerHTML = "";
        const step = workflow.steps[index];
        if (!step) return;

        function renderDetails() {
            formEl.innerHTML = "";
            const h = document.createElement("div");
            h.innerHTML = `<h4>Step ${index + 1}: ${step.action}</h4>`;
            formEl.appendChild(h);

            const params = step.params || {};
            const details = document.createElement("div");
            details.id = "details";
            Object.keys(params).forEach((k) => {
                const p = document.createElement("div");
                const val = params[k];
                if (k === "context") {
                    let disp = "";
                    if (typeof val === "string") disp = val;
                    else if (typeof val === "object") {
                        disp = val.type || "";
                        if (val.selector) disp += `: ${val.selector}`;
                        else if (val.name) disp += `: ${val.name}`;
                    }
                    p.innerHTML = `<strong>context</strong>: <span>${disp}</span>`;
                } else {
                    p.innerHTML = `<strong>${k}</strong>: <span>${String(params[k])}</span>`;
                }
                details.appendChild(p);
            });
            formEl.appendChild(details);

            const btnRow = document.createElement("div");
            btnRow.style.marginTop = "8px";
            const editBtn = document.createElement("button");
            editBtn.textContent = "Edit";
            editBtn.onclick = () => renderEdit();
            btnRow.appendChild(editBtn);

            const del = document.createElement("button");
            del.textContent = "Delete step";
            del.style.marginLeft = "8px";
            del.onclick = () => {
                workflow.steps.splice(index, 1);
                renderList();
                setActive(Math.max(0, index - 1));
            };
            btnRow.appendChild(del);

            formEl.appendChild(btnRow);

            // Edit as JSON button
            const jsonRow = document.createElement("div");
            jsonRow.style.marginTop = "8px";
            const editJsonBtn = document.createElement("button");
            editJsonBtn.textContent = "Edit as JSON";
            editJsonBtn.onclick = () => {
                // replace details with a JSON editor for params
                formEl.innerHTML = "";
                const h2 = document.createElement("div");
                h2.innerHTML = `<h4>Edit JSON Step ${index + 1}: ${step.action}</h4>`;
                formEl.appendChild(h2);
                const ta = document.createElement("textarea");
                ta.style.width = "100%";
                ta.style.height = "220px";
                ta.value = JSON.stringify(step.params || {}, null, 2);
                formEl.appendChild(ta);
                const save = document.createElement("button");
                save.textContent = "Save JSON";
                const cancel = document.createElement("button");
                cancel.textContent = "Cancel";
                cancel.style.marginLeft = "8px";
                save.onclick = () => {
                    try {
                        step.params = JSON.parse(ta.value);
                        renderList();
                        renderDetails();
                    } catch (e) {
                        alert("Invalid JSON");
                    }
                };
                cancel.onclick = () => renderDetails();
                formEl.appendChild(save);
                formEl.appendChild(cancel);
            };
            jsonRow.appendChild(editJsonBtn);
            formEl.appendChild(jsonRow);
        }

        async function renderEdit() {
            formEl.innerHTML = "";
            const h = document.createElement("div");
            h.innerHTML = `<h4>Edit Step ${index + 1}: ${step.action}</h4>`;
            formEl.appendChild(h);
            // Ensure actions/models are loaded before rendering editor
            await ensureActionsLoaded();
            // Render parameter editors based on action model
            const paramsEditor = createParamsEditor(step.action, step.params || {}, formEl);

            const save = document.createElement("button");
            save.textContent = "Save";
            save.onclick = () => {
                const newParams = paramsEditor.collect();
                step.params = newParams;
                renderList();
                renderDetails();
            };
            const cancel = document.createElement("button");
            cancel.textContent = "Cancel";
            cancel.style.marginLeft = "8px";
            cancel.onclick = () => {
                renderDetails();
            };
            formEl.appendChild(save);
            formEl.appendChild(cancel);
        }

        if (editMode) renderEdit();
        else renderDetails();
    }

    function insertAt(index, actionId, label, params) {
        const actionName = actionId || prompt("Action id to insert (e.g. click):");
        if (!actionName) return;
        let parsedParams = params || {};
        if (!params) {
            const paramsText = prompt("Initial params as JSON", "{}") || "{}";
            try {
                parsedParams = JSON.parse(paramsText);
            } catch (e) {
                alert("invalid json");
                return;
            }
        }
        const step = { action: actionName, params: parsedParams };
        if (label) step.label = label;
        workflow.steps.splice(index, 0, step);
        renderList();
        setActive(index);
    }

    // Drag behavior for playhead
    (function enableDrag() {
        let dragging = false;
        let startY = 0;
        function onMouseDown(e) {
            dragging = true;
            playhead.style.cursor = "grabbing";
            startY = e.clientY;
            document.addEventListener("mousemove", onMouseMove);
            document.addEventListener("mouseup", onMouseUp);
        }
        function onMouseMove(e) {
            if (!dragging) return;
            const containerRect = container.getBoundingClientRect();
            const minY = listEl.getBoundingClientRect().top - containerRect.top + 4;
            const maxY =
                listEl.getBoundingClientRect().bottom - containerRect.top - 4 - parseInt(playhead.style.height);
            let y = e.clientY - containerRect.top - parseInt(playhead.style.height) / 2;
            if (y < minY) y = minY;
            if (y > maxY) y = maxY;
            playhead.style.top = y + "px";
            // highlight nearest item while dragging
            const items = Array.from(listEl.querySelectorAll(".action-item"));
            if (items.length === 0) return;
            const centers = items.map((it) => {
                const r = it.getBoundingClientRect();
                return { it, center: r.top + r.height / 2 };
            });
            const absY = e.clientY;
            let nearestIndex = 0;
            let nearestDist = Infinity;
            centers.forEach((c, i) => {
                const d = Math.abs(c.center - absY);
                if (d < nearestDist) {
                    nearestDist = d;
                    nearestIndex = i;
                }
            });
            items.forEach((it, i) => (it.style.background = i === nearestIndex ? "#f0f8ff" : ""));
        }
        function onMouseUp(e) {
            if (!dragging) return;
            dragging = false;
            playhead.style.cursor = "grab";
            document.removeEventListener("mousemove", onMouseMove);
            document.removeEventListener("mouseup", onMouseUp);
            // snap to nearest
            const items = Array.from(listEl.querySelectorAll(".action-item"));
            if (items.length === 0) return;
            const absY = e.clientY;
            let nearestIndex = 0;
            let nearestDist = Infinity;
            items.forEach((it, i) => {
                const r = it.getBoundingClientRect();
                const center = r.top + r.height / 2;
                const d = Math.abs(center - absY);
                if (d < nearestDist) {
                    nearestDist = d;
                    nearestIndex = i;
                }
            });
            setActive(nearestIndex);
        }
        playhead.addEventListener("mousedown", onMouseDown);
    })();

    saveBtn.addEventListener("click", async () => {
        const body = Object.assign({}, workflow);
        const nameValue = workflowNameInput.value.trim();

        // Convert display name to filename format (lowercase, dashes instead of spaces)
        if (nameValue) {
            // Store the display name (with spaces and capitals)
            body.displayName = nameValue;

            // Convert to dash-separated lowercase filename
            const fileName = nameValue
                .toLowerCase()
                .replace(/\s+/g, "-") // Replace spaces with dashes
                .replace(/[^a-z0-9-]/g, "") // Remove special characters
                .replace(/-+/g, "-") // Replace multiple dashes with single dash
                .replace(/^-|-$/g, ""); // Remove leading/trailing dashes

            body.name = `${fileName}.json`;
        } else if (!body.name || body.name === "unsaved") {
            body.name = `workflow-${Date.now()}.json`;
            body.displayName = "unsaved";
        }

        // Save browser size settings
        const browserWidth = parseInt(document.getElementById("browserWidth")?.value) || 1280;
        const browserHeight = parseInt(document.getElementById("browserHeight")?.value) || 720;
        body.browserWidth = browserWidth;
        body.browserHeight = browserHeight;

        workflow.name = body.name;
        workflow.displayName = body.displayName;
        workflow.browserWidth = browserWidth;
        workflow.browserHeight = browserHeight;

        try {
            const response = await fetch("/api/workflows", {
                method: "POST",
                headers: { "content-type": "application/json" },
                body: JSON.stringify(body)
            });
            const j = await response.json();
            const savedName = body.displayName || (j.name || "ok").replace(/\.json$/i, "");
            alert("saved: " + savedName);
            // Refresh the workflows list
            await fetchWorkflowsList();
        } catch (e) {
            alert("save failed");
        }
    });

    // Visual feedback toggle
    const visualFeedbackCheckbox = document.getElementById("visualFeedback");
    if (visualFeedbackCheckbox) {
        visualFeedbackCheckbox.addEventListener("change", async () => {
            const enabled = visualFeedbackCheckbox.checked;
            try {
                const response = await fetch("/api/visual-feedback", {
                    method: "POST",
                    headers: { "content-type": "application/json" },
                    body: JSON.stringify({
                        enable: enabled,
                        options: {
                            showCursor: true,
                            showClicks: true,
                            showHighlights: true,
                            showLabels: true
                        }
                    })
                });
                const result = await response.json();
                if (response.ok) {
                    console.log("Visual feedback", enabled ? "enabled" : "disabled");
                } else {
                    alert("Failed to toggle visual feedback: " + result.error);
                    visualFeedbackCheckbox.checked = !enabled;
                }
            } catch (err) {
                alert("Error toggling visual feedback: " + err.message);
                visualFeedbackCheckbox.checked = !enabled;
            }
        });
    }

    runBtn.addEventListener("click", async () => {
        const visualFeedback = document.getElementById("visualFeedback")?.checked || false;
        const browserWidth = parseInt(document.getElementById("browserWidth")?.value) || 1280;
        const browserHeight = parseInt(document.getElementById("browserHeight")?.value) || 720;

        // Reset previous run results
        document.querySelectorAll(".action-item").forEach((item) => {
            item.style.backgroundColor = "";
            item.style.borderColor = "";
            const errorDiv = item.querySelector(".error-message");
            if (errorDiv) {
                errorDiv.remove();
            }
        });

        try {
            const response = await fetch("/api/run", {
                method: "POST",
                headers: { "content-type": "application/json" },
                body: JSON.stringify({
                    workflow,
                    visualFeedback,
                    visualFeedbackOptions: {
                        showCursor: true,
                        showClicks: true,
                        showHighlights: true,
                        showLabels: true
                    },
                    browserWidth,
                    browserHeight
                })
            });

            // Handle Server-Sent Events stream
            const reader = response.body.getReader();
            const decoder = new TextDecoder();
            let buffer = "";

            while (true) {
                const { done, value } = await reader.read();
                if (done) break;

                buffer += decoder.decode(value, { stream: true });
                const lines = buffer.split("\n");
                buffer = lines.pop(); // Keep incomplete line in buffer

                for (const line of lines) {
                    if (line.startsWith("data: ")) {
                        const data = JSON.parse(line.slice(6));

                        if (data.complete) {
                            console.log("[Workflow] Execution complete");
                            continue;
                        }

                        const { index, result: stepResult } = data;
                        const item = document.querySelector(`.action-item[data-index="${index}"]`);

                        if (item) {
                            if (stepResult.ok === true || (stepResult.ok !== false && !stepResult.error)) {
                                // Success - green background
                                item.style.backgroundColor = "#d4edda";
                                item.style.borderColor = "#c3e6cb";
                            } else {
                                // Failure - light red background
                                item.style.backgroundColor = "#f8d7da";
                                item.style.borderColor = "#f5c6cb";

                                // Add error message below the item
                                const errorDiv = document.createElement("div");
                                errorDiv.className = "error-message";
                                errorDiv.style.cssText =
                                    "margin-top: 6px; padding: 6px 8px; background: #fff3cd; border-left: 3px solid #dc3545; font-size: 12px; color: #721c24; border-radius: 3px;";
                                errorDiv.innerHTML = `<strong>Error:</strong> ${stepResult.error || "Action failed"}`;
                                item.appendChild(errorDiv);
                            }
                        }
                    }
                }
            }
        } catch (err) {
            console.error("[Workflow] Error:", err);
            alert("Workflow error: " + err.message);
        }
    });

    // Launch target button
    const launchBtn = document.getElementById("launchTarget");
    if (launchBtn)
        launchBtn.addEventListener("click", async () => {
            launchBtn.disabled = true;
            try {
                const r = await fetch("/api/launch");
                const j = await r.json();
                if (r.ok) alert("Launched Chrome: " + JSON.stringify(j));
                else alert("Launch failed: " + JSON.stringify(j));
            } catch (e) {
                alert("Launch error");
            }
            launchBtn.disabled = false;
        });

    // recording handled via inspector helpers (start/stop)

    // Load workflow button handler
    loadWorkflowBtn.addEventListener("click", () => {
        const selected = workflowSelector.value;
        if (!selected) {
            alert("Please select a workflow to load");
            return;
        }
        loadWorkflowByName(selected);
        saveState();
    });

    // Update workflow name as user types
    workflowNameInput.addEventListener("input", () => {
        workflow.displayName = workflowNameInput.value;
    });

    // Clear workflow button handler
    if (clearBtn) {
        clearBtn.addEventListener("click", () => {
            if (confirm("Are you sure you want to clear the current workflow? This will reset everything.")) {
                // Reset workflow to default state
                workflow = { name: "unsaved", steps: [] };
                workflow.steps.push({ action: "placeholder", params: { note: "no actions yet" } });
                workflowNameInput.value = "unsaved";
                workflowSelector.value = "";

                // Reset browser size to defaults
                document.getElementById("browserWidth").value = 1280;
                document.getElementById("browserHeight").value = 720;

                // Re-render and reset
                renderList();
                setActive(0);
                formEl.innerHTML = "<p style='color: #666;'>Select an action to edit its parameters.</p>";
            }
        });
    }

    // toolbar button bindings now open an insert UI in the editor area
    (function toolbarBindings() {
        const insertAboveBtn = document.getElementById("insertAbove");
        const insertBelowBtn = document.getElementById("insertBelow");

        insertAboveBtn.addEventListener("click", () => {
            if (activeIndex == null) return;
            openInsertEditor(activeIndex, /*below=*/ false);
        });
        insertBelowBtn.addEventListener("click", () => {
            if (activeIndex == null) return;
            openInsertEditor(activeIndex, /*below=*/ true);
        });
    })();

    async function openInsertEditor(targetIndex, below) {
        formEl.innerHTML = "";
        const header = document.createElement("div");
        header.innerHTML = `<h4>Insert ${below ? "Below" : "Above"} Step ${targetIndex + 1}</h4>`;
        formEl.appendChild(header);
        // Action selector
        const select = document.createElement("select");
        select.id = "insertActionSelect";
        select.style.width = "100%";
        select.style.marginTop = "8px";
        const emptyOpt = document.createElement("option");
        emptyOpt.value = "";
        emptyOpt.textContent = "-- choose action --";
        select.appendChild(emptyOpt);
        await ensureActionsLoaded();
        (availableActions || []).forEach((a) => {
            const opt = document.createElement("option");
            opt.value = a.id;
            opt.textContent = a.title || a.id;
            select.appendChild(opt);
        });
        formEl.appendChild(select);

        // Workflow selector (optional); selecting a workflow will insert its steps
        await fetchWorkflowsList();
        const wfSelect = document.createElement("select");
        wfSelect.id = "insertWorkflowSelect";
        wfSelect.style.width = "100%";
        wfSelect.style.marginTop = "8px";
        const wfEmpty = document.createElement("option");
        wfEmpty.value = "";
        wfEmpty.textContent = "-- (optional) choose workflow to insert multiple steps --";
        wfSelect.appendChild(wfEmpty);
        (availableWorkflows || []).forEach((filename) => {
            const o = document.createElement("option");
            o.value = filename;
            o.textContent = filename.replace(/\.json$/i, "");
            wfSelect.appendChild(o);
        });
        formEl.appendChild(wfSelect);

        const labelInput = document.createElement("input");
        labelInput.placeholder = "Label (optional)";
        labelInput.style.width = "100%";
        labelInput.style.marginTop = "8px";
        formEl.appendChild(labelInput);

        // placeholder for params editor (used only for single action)
        const paramsContainer = document.createElement("div");
        paramsContainer.style.marginTop = "8px";
        formEl.appendChild(paramsContainer);

        const previewDiv = document.createElement("div");
        previewDiv.style.marginTop = "8px";
        previewDiv.style.padding = "8px";
        previewDiv.style.background = "#f9f9f9";
        previewDiv.style.border = "1px solid #e0e0e0";
        previewDiv.style.borderRadius = "4px";
        previewDiv.style.maxHeight = "200px";
        previewDiv.style.overflow = "auto";
        previewDiv.innerHTML = "<em>No workflow selected</em>";
        formEl.appendChild(previewDiv);

        const btnRow = document.createElement("div");
        btnRow.style.marginTop = "10px";
        const addBtn = document.createElement("button");
        addBtn.textContent = "Add";
        const cancelBtn = document.createElement("button");
        cancelBtn.textContent = "Cancel";
        cancelBtn.style.marginLeft = "8px";
        btnRow.appendChild(addBtn);
        btnRow.appendChild(cancelBtn);
        formEl.appendChild(btnRow);

        let paramsEditor = null;
        // action change: build params editor if action chosen and no workflow selected
        select.onchange = () => {
            const aid = select.value;
            // clear preview if action selected
            if (aid) {
                wfSelect.value = "";
                previewDiv.innerHTML = "<em>No workflow selected</em>";
            }
            paramsContainer.innerHTML = "";
            if (!aid) return;
            paramsEditor = createParamsEditor(aid, {}, paramsContainer);
        };

        // workflow change: load preview and clear action params
        wfSelect.onchange = async () => {
            const filename = wfSelect.value;
            paramsContainer.innerHTML = "";
            paramsEditor = null;
            if (!filename) {
                previewDiv.innerHTML = "<em>No workflow selected</em>";
                return;
            }
            try {
                const r = await fetch(`/api/workflows/${encodeURIComponent(filename)}`);
                const wf = await r.json();
                previewDiv.innerHTML = `<strong>${wf.displayName || wf.name || filename}</strong><br><small>${
                    wf.steps.length
                } step(s)</small><br><pre style="font-size:11px;margin-top:6px;">${JSON.stringify(
                    wf.steps,
                    null,
                    2
                )}</pre>`;
                // clear action select when a workflow is chosen
                select.value = "";
            } catch (e) {
                previewDiv.innerHTML = "<em>Error loading workflow preview</em>";
            }
        };

        addBtn.onclick = async () => {
            const filename = wfSelect.value;
            const insertIndex = below ? targetIndex + 1 : targetIndex;
            const label = labelInput.value;
            if (filename) {
                // insert a single wrapper step that includes the workflow file
                try {
                    const wrapper = {
                        action: "include-workflow",
                        params: { workflowFile: filename }
                    };
                    if (label) wrapper.label = label + ": " + filename.replace(/\.json$/i, "");
                    workflow.steps.splice(insertIndex, 0, wrapper);
                    renderList();
                    setActive(insertIndex);
                    renderToolbar();
                } catch (e) {
                    alert("Failed to insert workflow wrapper: " + e.message);
                }
            } else {
                // insert single action
                const actionId = select.value;
                if (!actionId) return alert("Select an action or a workflow");
                const params = paramsEditor ? paramsEditor.collect() : {};
                insertAt(insertIndex, actionId, label, params);
                renderToolbar();
            }
        };
        cancelBtn.onclick = () => {
            openEditorFor(activeIndex);
        };
    }

    // fetch available actions from backend
    (async function loadActions() {
        try {
            const res = await fetch("/api/actions");
            availableActions = await res.json();
        } catch (e) {
            availableActions = [];
        }
        renderToolbar();
    })();

    async function ensureActionsLoaded() {
        if (availableActions && availableActions.length) return;
        try {
            const res = await fetch("/api/actions");
            availableActions = await res.json();
        } catch (e) {
            availableActions = [];
        }
    }

    // Helper: get action model by id
    function getActionModel(actionId) {
        if (!availableActions) return null;
        const a = availableActions.find((x) => x.id === actionId);
        return a ? a.model || [] : null;
    }

    // Helper: separate delay fields from other fields
    function separateDelayFields(model) {
        const delayFields = [];
        const otherFields = [];
        (model || []).forEach((field) => {
            if (field.name === "beforeDelay" || field.name === "afterDelay") {
                delayFields.push(field);
            } else {
                otherFields.push(field);
            }
        });
        return { delayFields, otherFields };
    }

    // Create a params editor inside `container` for actionId. Returns { collect() }
    function createParamsEditor(actionId, initial = {}, container) {
        const fullModel = getActionModel(actionId) || [];
        const { delayFields, otherFields } = separateDelayFields(fullModel);
        const inputs = {};

        // Add a Context selector for targeting frames/windows unless action model defines its own
        const hasContextField = (fullModel || []).some((f) => f.name === "context");
        if (!hasContextField) {
            const ctxWrap = document.createElement("div");
            ctxWrap.className = "field";
            ctxWrap.style.marginTop = "8px";

            const ctxLabel = document.createElement("label");
            ctxLabel.textContent = "Context (target frame/window)";
            ctxWrap.appendChild(ctxLabel);

            const ctxRow = document.createElement("div");
            ctxRow.style.display = "flex";
            ctxRow.style.gap = "8px";
            ctxRow.style.marginTop = "6px";

            const ctxSelect = document.createElement("select");
            ["main", "iframe", "child", "custom"].forEach((v) => {
                const o = document.createElement("option");
                o.value = v;
                o.textContent = v;
                ctxSelect.appendChild(o);
            });
            ctxSelect.value = "main";
            ctxSelect.style.width = "140px";

            const ctxInput = document.createElement("input");
            ctxInput.type = "text";
            ctxInput.placeholder = "selector or window name (optional)";
            ctxInput.style.flex = "1";
            ctxInput.style.display = "none";

            ctxRow.appendChild(ctxSelect);
            ctxRow.appendChild(ctxInput);
            ctxWrap.appendChild(ctxRow);
            container.appendChild(ctxWrap);

            inputs["context"] = {
                field: { name: "context", type: "context" },
                el: { select: ctxSelect, input: ctxInput }
            };

            ctxSelect.onchange = () => {
                ctxInput.style.display = ctxSelect.value === "main" ? "none" : "block";
            };

            // populate from initial if present
            if (initial && initial.context) {
                const c = initial.context;
                if (typeof c === "string") {
                    inputs["context"].el.select.value = c;
                    inputs["context"].el.input.style.display = c === "main" ? "none" : "block";
                } else if (typeof c === "object") {
                    const t = c.type || (c.selector ? "iframe" : "child");
                    inputs["context"].el.select.value = t;
                    inputs["context"].el.input.value = c.selector || c.name || "";
                    inputs["context"].el.input.style.display = t === "main" ? "none" : "block";
                }
            }
        }

        const model = otherFields;
        if (!model || model.length === 0) {
            // If there are initial params, render simple inferred fields instead of raw JSON
            const keys = initial ? Object.keys(initial) : [];
            if (keys.length) {
                keys.forEach((k) => {
                    if (k === "context" && inputs["context"]) return; // already rendered special context input
                    const val = initial[k];
                    const label = document.createElement("label");
                    label.textContent = k;

                    const fieldWrap = document.createElement("div");
                    fieldWrap.className = "field";
                    fieldWrap.style.padding = "6px 0";
                    fieldWrap.style.borderBottom = "1px solid #e6e6e6";
                    fieldWrap.appendChild(label);

                    let inputEl;
                    const t = typeof val;
                    if (t === "boolean") {
                        inputEl = document.createElement("input");
                        inputEl.type = "checkbox";
                        inputEl.checked = !!val;
                    } else if (t === "number") {
                        inputEl = document.createElement("input");
                        inputEl.type = "number";
                        inputEl.value = val;
                    } else {
                        inputEl = document.createElement("input");
                        inputEl.type = "text";
                        inputEl.value = val;
                    }
                    inputEl.style.width = "100%";
                    inputEl.style.marginBottom = "6px";
                    fieldWrap.appendChild(inputEl);
                    container.appendChild(fieldWrap);
                    inputs[k] = { field: { name: k, type: typeof val }, el: inputEl };
                });
                return {
                    collect: () => {
                        const out = {};
                        Object.keys(inputs).forEach((k) => {
                            const { field, el } = inputs[k];
                            if (field.type === "boolean") out[k] = !!el.checked;
                            else if (field.type === "number") out[k] = el.value === "" ? null : Number(el.value);
                            else {
                                // handle context composite input
                                if (field.type === "context" && el && el.select) {
                                    const sel = el.select.value;
                                    const txt = el.input && el.input.value && el.input.value.trim();
                                    if (sel === "main") out[k] = "main";
                                    else out[k] = { type: sel, selector: txt || undefined };
                                }
                                // handle selector composite inputs
                                else if (field.type === "selector" && el && el._selectorField) {
                                    const css = el._selectorField.value && el._selectorField.value.trim();
                                    const text = el._textField.value && el._textField.value.trim();
                                    const match = el._matchField.value;
                                    if (css && text) out[k] = { selector: css, text: text, match };
                                    else if (css) out[k] = css;
                                    else if (text) out[k] = { text: text, match };
                                    else out[k] = "";
                                } else out[k] = el.value;
                            }
                        });
                        return out;
                    }
                };
            }

            // Fallback: show a JSON editor when no model or initial params are provided
            const label = document.createElement("label");
            label.textContent = "params (json)";
            container.appendChild(label);
            const ta = document.createElement("textarea");
            ta.style.width = "100%";
            ta.style.height = "160px";
            ta.value = initial && Object.keys(initial).length ? JSON.stringify(initial, null, 2) : "{}";
            container.appendChild(ta);
            return {
                collect: () => {
                    try {
                        return JSON.parse(ta.value);
                    } catch (e) {
                        return {};
                    }
                }
            };
        }

        // Prepare containers for any declared field sets
        const fieldSetContainers = {};
        function appendFieldWrap(fieldWrap, field) {
            const fsName = field.fieldSet || field.fieldset;
            if (fsName) {
                if (!fieldSetContainers[fsName]) {
                    const fs = document.createElement("fieldset");
                    fs.className = "model-fieldset";
                    const legend = document.createElement("legend");
                    legend.textContent = fsName;
                    fs.appendChild(legend);
                    container.appendChild(fs);
                    fieldSetContainers[fsName] = fs;
                }
                fieldSetContainers[fsName].appendChild(fieldWrap);
            } else {
                container.appendChild(fieldWrap);
            }
        }

        model.forEach((field) => {
            const name = field.name;
            // Force `saveToDataSource` to be treated as a select in the UI
            const type = name === "saveToDataSource" ? "select" : field.type || "string";
            const description = field.description || "";
            const label = document.createElement("label");
            label.textContent = field.label || field.name + (field.required ? " *" : "");

            const fieldWrap = document.createElement("div");
            fieldWrap.className = "field dark " + type + "-field";

            fieldWrap.style.borderBottom = "1px solid #e6e6e6";
            fieldWrap.appendChild(label);
            fieldWrap.dataset.fieldName = name; // Store field name for conditional logic

            let inputEl = null;
            if (type === "boolean") {
                inputEl = document.createElement("input");
                inputEl.type = "checkbox";
                inputEl.checked = !!initial[name];
                fieldWrap.className = "field checkbox-field";
                fieldWrap.appendChild(inputEl);
                appendFieldWrap(fieldWrap, field);
            } else if (type === "number") {
                inputEl = document.createElement("input");
                inputEl.type = "number";
                inputEl.value = initial[name] !== undefined ? initial[name] : field.default || "";
                fieldWrap.appendChild(inputEl);
                appendFieldWrap(fieldWrap, field);
            } else if (type === "enum" || type === "select") {
                inputEl = document.createElement("select");

                const toSlug = (text) => {
                    return String(text)
                        .toLowerCase()
                        .replace(/[^a-z0-9]+/g, "-")
                        .replace(/^-+|-+$/g, "");
                };

                const populateOptions = (opts) => {
                    inputEl.innerHTML = "";
                    const placeholder = document.createElement("option");
                    placeholder.value = "";
                    placeholder.textContent = "choose data source (optional)";
                    inputEl.appendChild(placeholder);
                    (opts || []).forEach((opt) => {
                        const o = document.createElement("option");
                        if (typeof opt === "string") {
                            o.value = toSlug(opt);
                            o.textContent = opt;
                        } else if (opt && typeof opt === "object") {
                            const display = opt.name || opt.title || opt.value || "";
                            o.value = opt.slug || toSlug(display);
                            o.textContent = display + (opt.type ? ` (${opt.type})` : "");
                        } else {
                            o.value = "";
                            o.textContent = "";
                        }
                        inputEl.appendChild(o);
                    });

                    if (initial[name] !== undefined && initial[name] !== null && initial[name] !== "") {
                        // initial may be provided as slug or full name; try both
                        const tryVal = String(initial[name]);
                        const slugVal = toSlug(tryVal);
                        if (Array.from(inputEl.options).some((op) => op.value === tryVal)) inputEl.value = tryVal;
                        else if (Array.from(inputEl.options).some((op) => op.value === slugVal))
                            inputEl.value = slugVal;
                        else inputEl.value = "";
                    }
                };

                // If the field provides explicit options, use them
                if ((field.options || []).length) {
                    populateOptions(field.options);
                }
                // Special-case: dynamically populate data source names for saveToDataSource
                else if (name === "saveToDataSource") {
                    if (availableDataSources && availableDataSources.length) {
                        populateOptions(availableDataSources.map((d) => d.name));
                    } else {
                        // fetch and cache data sources, then populate
                        fetch("/api/datasources")
                            .then((r) => r.json())
                            .then((j) => {
                                availableDataSources = j.sources || [];
                                populateOptions(availableDataSources.map((d) => d.name));
                            })
                            .catch(() => {
                                // ignore failures here; leave select empty
                            });
                    }
                }

                fieldWrap.appendChild(inputEl);
                appendFieldWrap(fieldWrap, field);
            } else if (type === "json") {
                inputEl = document.createElement("textarea");
                inputEl.style.width = "100%";
                inputEl.value = initial[name]
                    ? JSON.stringify(initial[name])
                    : field.default
                      ? JSON.stringify(field.default)
                      : "";
                fieldWrap.appendChild(inputEl);
                appendFieldWrap(fieldWrap, field);
            } else {
                if (type === "selector") {
                    // Composite selector editor: CSS selector OR text matcher
                    const wrap = document.createElement("div");

                    const cssLabel = document.createElement("div");
                    cssLabel.style.fontSize = "12px";
                    cssLabel.style.opacity = "0.85";
                    cssLabel.textContent = "CSS selector (optional)";
                    wrap.appendChild(cssLabel);

                    const cssInput = document.createElement("input");
                    cssInput.type = "text";
                    cssInput.placeholder = "#id .class > a";
                    cssInput.style.width = "100%";
                    cssInput.style.marginBottom = "6px";
                    cssInput.classList.add("data-enabled-input"); // Enable data context menu
                    // Locate button to pick element from page
                    const locateBtn = document.createElement("button");
                    locateBtn.textContent = "Locate";
                    locateBtn.style.marginLeft = "8px";
                    locateBtn.style.padding = "6px";
                    locateBtn.onclick = async (ev) => {
                        ev.preventDefault();
                        // Use CDP Overlay.setInspectMode (pure CDP, no script injection)
                        try {
                            // start inspector session on server in overlay mode
                            const r = await fetch("/api/inspect/start", {
                                method: "POST",
                                headers: { "content-type": "application/json" },
                                body: JSON.stringify({ mode: "overlay" })
                            });
                            const j = await r.json();
                            if (!r.ok || !j.sessionId) {
                                alert(
                                    "Failed to start inspector. Make sure Chrome is attached (run a workflow first)."
                                );
                                return;
                            }
                            const sessionId = j.sessionId;
                            // show simple overlay while waiting for selection
                            const overlay = document.createElement("div");
                            overlay.style.position = "fixed";
                            overlay.style.left = "0";
                            overlay.style.top = "0";
                            overlay.style.right = "0";
                            overlay.style.bottom = "0";
                            overlay.style.background = "rgba(0,0,0,0.4)";
                            overlay.style.zIndex = 99999;
                            overlay.innerHTML =
                                '<div style="position:absolute;left:50%;top:50%;transform:translate(-50%,-50%);background:#fff;padding:18px;border-radius:6px;box-shadow:0 4px 20px rgba(0,0,0,0.2);">Click target element in the debug browser. Using CDP Overlay (no script injection).<div style="margin-top:8px"><button id="cancelInspectBtn">Cancel</button></div></div>';
                            document.body.appendChild(overlay);

                            let stopped = false;
                            const poll = async () => {
                                if (stopped) return;
                                try {
                                    const p = await fetch(
                                        `/api/inspect/poll?sessionId=${encodeURIComponent(sessionId)}`
                                    );
                                    const pj = await p.json();
                                    if (pj && pj.events && pj.events.length) {
                                        const ev = pj.events[0];
                                        if (ev && ev.selector) {
                                            cssInput.value = ev.selector;
                                        }
                                        stopped = true;
                                        // stop session
                                        await fetch("/api/inspect/stop", {
                                            method: "POST",
                                            headers: { "content-type": "application/json" },
                                            body: JSON.stringify({ sessionId })
                                        });
                                        if (overlay && overlay.parentNode) overlay.parentNode.removeChild(overlay);
                                        return;
                                    }
                                } catch (e) {
                                    // ignore
                                }
                                setTimeout(poll, 300);
                            };
                            poll();
                            const cancelBtn = overlay.querySelector("#cancelInspectBtn");
                            cancelBtn.onclick = async () => {
                                stopped = true;
                                try {
                                    await fetch("/api/inspect/stop", {
                                        method: "POST",
                                        headers: { "content-type": "application/json" },
                                        body: JSON.stringify({ sessionId })
                                    });
                                } catch (e) {}
                                if (overlay && overlay.parentNode) overlay.parentNode.removeChild(overlay);
                            };
                        } catch (e) {
                            alert("Inspector error: " + e.message);
                        }
                    };
                    // if initial is object with selector, populate
                    if (initial[name] && typeof initial[name] === "object" && initial[name].selector)
                        cssInput.value = initial[name].selector;
                    else if (typeof initial[name] === "string") cssInput.value = initial[name];
                    // place input and locate button in a row
                    const cssRow = document.createElement("div");
                    cssRow.style.display = "flex";
                    cssRow.style.alignItems = "center";
                    cssRow.appendChild(cssInput);
                    cssRow.appendChild(locateBtn);
                    wrap.appendChild(cssRow);

                    const textLabel = document.createElement("div");
                    textLabel.style.fontSize = "12px";
                    textLabel.style.opacity = "0.85";
                    textLabel.textContent = "Inner text match (optional)";
                    wrap.appendChild(textLabel);

                    const textInput = document.createElement("input");
                    textInput.type = "text";
                    textInput.placeholder = "Button text or link text";
                    textInput.style.width = "70%";
                    textInput.style.marginRight = "6px";
                    textInput.classList.add("data-enabled-input"); // Enable data context menu
                    if (initial[name] && typeof initial[name] === "object" && initial[name].text)
                        textInput.value = initial[name].text;
                    wrap.appendChild(textInput);

                    const matchSelect = document.createElement("select");
                    const opt1 = document.createElement("option");
                    opt1.value = "contains";
                    opt1.textContent = "contains";
                    const opt2 = document.createElement("option");
                    opt2.value = "exact";
                    opt2.textContent = "exact";
                    matchSelect.appendChild(opt1);
                    matchSelect.appendChild(opt2);
                    matchSelect.style.width = "28%";
                    if (initial[name] && typeof initial[name] === "object" && initial[name].match)
                        matchSelect.value = initial[name].match;
                    wrap.appendChild(matchSelect);

                    fieldWrap.appendChild(wrap);
                    appendFieldWrap(fieldWrap, field);
                    inputEl = { _selectorField: cssInput, _textField: textInput, _matchField: matchSelect };
                } else {
                    // string, file, etc.
                    inputEl = document.createElement("input");
                    inputEl.type = "text";
                    inputEl.value = initial[name] !== undefined ? initial[name] : field.default || "";
                    inputEl.classList.add("data-enabled-input"); // Enable data context menu
                    fieldWrap.appendChild(inputEl);
                    appendFieldWrap(fieldWrap, field);
                }
            }

            if (description !== "") {
                const descriptionEl = document.createElement("div");
                descriptionEl.className = "description";
                descriptionEl.textContent = description;
                fieldWrap.appendChild(descriptionEl);
            }

            inputs[name] = { field, el: inputEl };
        });

        // Reorder and conditional visibility for data-source related fields
        (function () {
            const saveInputEntry = inputs["saveToDataSource"];
            const saveInput = saveInputEntry && saveInputEntry.el;
            const saveWrap = container.querySelector('[data-field-name="saveToDataSource"]');
            const storeWrap = container.querySelector('[data-field-name="storeExtracted"]');
            const dsFieldWrap = container.querySelector('[data-field-name="dataSourceField"]');

            function updateDataSourceDependentFields() {
                const val = saveInput
                    ? saveInput.value
                    : initial && initial.saveToDataSource
                      ? String(initial.saveToDataSource)
                      : "";
                const show = !!val;
                if (storeWrap) storeWrap.style.display = show ? "" : "none";
                if (dsFieldWrap) dsFieldWrap.style.display = show ? "" : "none";

                // Move them immediately after the saveToDataSource field
                try {
                    if (saveWrap && storeWrap && storeWrap.parentNode) {
                        saveWrap.parentNode.insertBefore(storeWrap, saveWrap.nextSibling);
                    }
                    if (saveWrap && dsFieldWrap && dsFieldWrap.parentNode) {
                        const after =
                            storeWrap && storeWrap.parentNode === saveWrap.parentNode
                                ? storeWrap.nextSibling
                                : saveWrap.nextSibling;
                        saveWrap.parentNode.insertBefore(dsFieldWrap, after);
                    }
                } catch (e) {
                    // ignore DOM rearrange errors
                }
            }

            if (saveInput && saveInput.addEventListener) {
                saveInput.addEventListener("change", updateDataSourceDependentFields);

                // Observe option changes (populateOptions may replace children)
                try {
                    const mo = new MutationObserver(() => updateDataSourceDependentFields());
                    mo.observe(saveInput, { childList: true });
                } catch (e) {}
            }

            // Initial state
            updateDataSourceDependentFields();
        })();

        // Render delay fields first in a highlighted section
        if (delayFields.length > 0) {
            const delaySection = document.createElement("div");
            delaySection.style.padding = "10px";
            delaySection.style.background = "#fffbea";
            delaySection.style.border = "1px solid #ffd700";
            delaySection.style.borderRadius = "4px";
            delaySection.style.marginBottom = "12px";

            const delayTitle = document.createElement("div");
            delayTitle.className = "title";
            delayTitle.textContent = "⏱️ Timing";
            delayTitle.style.fontWeight = "bold";
            delayTitle.style.marginBottom = "8px";
            delayTitle.style.fontSize = "13px";
            delaySection.appendChild(delayTitle);

            const delayCols = document.createElement("div");
            delayCols.className = "cols";
            delaySection.appendChild(delayCols);

            delayFields.forEach((field) => {
                const fieldWrap = document.createElement("div");
                fieldWrap.className = "field col";
                fieldWrap.style.marginBottom = "8px";
                fieldWrap.style.width = "50%";

                const label = document.createElement("label");
                label.textContent = field.name === "beforeDelay" ? "Before Delay (ms)" : "After Delay (ms)";
                label.style.display = "block";
                label.style.fontSize = "12px";
                label.style.marginBottom = "4px";
                fieldWrap.appendChild(label);

                const input = document.createElement("input");
                input.type = "number";
                input.min = "0";
                input.step = "100";
                input.placeholder = field.description || "0";
                input.value = initial[field.name] !== undefined ? initial[field.name] : field.default || 0;
                input.style.width = "100%";
                fieldWrap.appendChild(input);

                const hint = document.createElement("div");
                hint.style.fontSize = "11px";
                hint.style.color = "#666";
                hint.style.marginTop = "2px";
                hint.textContent = field.description || "";
                fieldWrap.appendChild(hint);

                delayCols.appendChild(fieldWrap);
                inputs[field.name] = { field, el: input };
            });

            container.appendChild(delaySection);
        }

        // Enable data context menu on all data-enabled inputs
        container.querySelectorAll(".data-enabled-input").forEach((input) => {
            enableDataContextMenu(input);
        });

        // Special handling for wait action: conditional field visibility and auto-labeling
        if (actionId === "wait" && inputs.type && inputs.type.el) {
            const typeSelect = inputs.type.el;
            const labelInput = inputs.label ? inputs.label.el : null;

            // Define which fields are relevant for each wait type
            const waitFieldMapping = {
                duration: ["duration"],
                element: ["selector", "timeout", "pollInterval"],
                visible: ["selector", "timeout", "pollInterval"],
                disappear: ["selector", "timeout", "pollInterval"],
                text: ["selector", "text", "timeout", "pollInterval"],
                url: ["url", "timeout", "pollInterval"],
                networkIdle: ["timeout"],
                pageLoad: ["timeout"]
            };

            // Function to update field visibility based on wait type
            const updateWaitFieldVisibility = () => {
                const selectedType = typeSelect.value;
                const relevantFields = waitFieldMapping[selectedType] || [];

                // Show/hide fields based on wait type
                container.querySelectorAll("[data-field-name]").forEach((fieldWrap) => {
                    const fieldName = fieldWrap.dataset.fieldName;
                    // Always show type and label fields
                    if (
                        fieldName === "type" ||
                        fieldName === "label" ||
                        fieldName === "beforeDelay" ||
                        fieldName === "afterDelay"
                    ) {
                        fieldWrap.style.display = "";
                    } else {
                        // Show only relevant fields for selected type
                        fieldWrap.style.display = relevantFields.includes(fieldName) ? "" : "none";
                    }
                });

                // Auto-populate label if empty
                if (labelInput && !labelInput.value.trim()) {
                    const labelMap = {
                        duration: "Wait for duration",
                        element: "Wait for element",
                        visible: "Wait until visible",
                        disappear: "Wait until disappears",
                        text: "Wait for text",
                        url: "Wait for URL",
                        networkIdle: "Wait for network idle",
                        pageLoad: "Wait for page load"
                    };
                    labelInput.value = labelMap[selectedType] || `Wait (${selectedType})`;
                }
            };

            // Update on initial load
            updateWaitFieldVisibility();

            // Update when type changes
            typeSelect.addEventListener("change", updateWaitFieldVisibility);
        }

        return {
            collect: () => {
                const out = {};
                Object.keys(inputs).forEach((k) => {
                    const { field, el } = inputs[k];
                    const t = field.type || "string";
                    if (t === "boolean") {
                        out[k] = !!el.checked;
                    } else if (t === "number") {
                        out[k] = el.value === "" ? null : Number(el.value);
                    } else if (t === "json") {
                        try {
                            out[k] = el.value ? JSON.parse(el.value) : null;
                        } catch (e) {
                            out[k] = el.value;
                        }
                    } else if (t === "context") {
                        const sel = el.select && el.select.value;
                        const txt = el.input && el.input.value && el.input.value.trim();
                        if (sel === "main") out[k] = "main";
                        else out[k] = { type: sel, selector: txt || undefined };
                    } else {
                        // handle composite selector editor objects
                        if (t === "selector" || (el && el._selectorField)) {
                            const css = el._selectorField && el._selectorField.value && el._selectorField.value.trim();
                            const text = el._textField && el._textField.value && el._textField.value.trim();
                            const match = el._matchField && el._matchField.value;
                            if (css && text) out[k] = { selector: css, text: text, match };
                            else if (css) out[k] = css;
                            else if (text) out[k] = { text: text, match };
                            else out[k] = "";
                        } else {
                            out[k] = el ? el.value : undefined;
                        }
                    }
                });
                return out;
            }
        };
    }

    // Note: workflow insertion is now handled inside openInsertEditor
    // --- Inspector / Recorder helpers ---
    // Generate a (reasonable) unique selector for an element within a given document
    function generateUniqueSelector(doc, el) {
        if (!el) return null;
        try {
            if (el.id) {
                const idSel = `#${CSS && CSS.escape ? CSS.escape(el.id) : el.id}`;
                const found = doc.querySelectorAll(idSel);
                if (found && found.length === 1) return idSel;
            }
        } catch (e) {}

        function segment(e) {
            const tag = e.tagName.toLowerCase();
            const cls =
                e.className && typeof e.className === "string" ? e.className.trim().split(/\s+/).filter(Boolean) : [];
            let seg = tag;
            if (cls.length) {
                seg +=
                    "." +
                    cls
                        .slice(0, 2)
                        .map((c) => (CSS && CSS.escape ? CSS.escape(c) : c))
                        .join(".");
            }
            try {
                const same = e.parentNode ? Array.from(e.parentNode.querySelectorAll(seg)) : [];
                if (same && same.length === 1) return seg;
            } catch (e) {}
            try {
                const children = Array.from(e.parentNode ? e.parentNode.children : []);
                let idx = 1;
                for (let i = 0; i < children.length; i++) {
                    if (children[i].tagName && children[i].tagName.toLowerCase() === tag) {
                        if (children[i] === e) {
                            idx = children
                                .slice(0, i + 1)
                                .filter((c) => c.tagName && c.tagName.toLowerCase() === tag).length;
                            break;
                        }
                    }
                }
                seg += `:nth-of-type(${idx})`;
            } catch (e) {}
            return seg;
        }

        const parts = [];
        let node = el;
        while (node && node.nodeType === 1 && node.tagName.toLowerCase() !== "html") {
            parts.unshift(segment(node));
            node = node.parentNode;
        }
        for (let start = parts.length - 1; start >= 0; start--) {
            const candidate = parts.slice(start).join(" > ");
            try {
                const found = doc.querySelectorAll(candidate);
                if (found && found.length === 1) return candidate;
            } catch (e) {}
        }
        return parts.join(" > ");
    }

    function openInspectorModal({ url = "/target.html", onSelect, allowMultiple = false } = {}) {
        const overlay = document.createElement("div");
        overlay.style.position = "fixed";
        overlay.style.left = "0";
        overlay.style.top = "0";
        overlay.style.right = "0";
        overlay.style.bottom = "0";
        overlay.style.background = "rgba(0,0,0,0.4)";
        overlay.style.zIndex = 9999;

        const panel = document.createElement("div");
        panel.style.position = "absolute";
        panel.style.left = "5%";
        panel.style.top = "5%";
        panel.style.width = "90%";
        panel.style.height = "85%";
        panel.style.background = "#fff";
        panel.style.borderRadius = "6px";
        panel.style.overflow = "hidden";
        panel.style.display = "flex";
        panel.style.flexDirection = "column";

        const header = document.createElement("div");
        header.style.padding = "8px";
        header.style.background = "#1976d2";
        header.style.color = "#fff";
        header.style.display = "flex";
        header.style.justifyContent = "space-between";
        header.style.alignItems = "center";
        header.innerHTML = `<div style="font-weight:600">Inspector</div>`;
        const stopBtn = document.createElement("button");
        stopBtn.textContent = "Close";
        stopBtn.style.marginLeft = "8px";
        header.appendChild(stopBtn);
        panel.appendChild(header);

        const iframe = document.createElement("iframe");
        iframe.src = url;
        iframe.style.flex = "1";
        iframe.style.border = "none";
        panel.appendChild(iframe);

        const footer = document.createElement("div");
        footer.style.padding = "8px";
        footer.style.display = "flex";
        footer.style.gap = "8px";
        footer.style.alignItems = "center";
        const info = document.createElement("div");
        info.style.flex = "1";
        info.textContent = "Click an element inside the frame to pick its selector.";
        footer.appendChild(info);
        panel.appendChild(footer);

        overlay.appendChild(panel);
        document.body.appendChild(overlay);

        let highlight = null;
        function removeHighlight() {
            try {
                if (highlight && highlight.parentNode) highlight.parentNode.removeChild(highlight);
            } catch (e) {}
            highlight = null;
        }

        function attach() {
            try {
                const doc = iframe.contentDocument || iframe.contentWindow.document;
                if (!doc) return;
                function mouseOverHandler(e) {
                    const target = e.target;
                    removeHighlight();
                    highlight = doc.createElement("div");
                    highlight.style.position = "absolute";
                    highlight.style.pointerEvents = "none";
                    highlight.style.background = "rgba(255,235,59,0.28)";
                    highlight.style.border = "2px solid rgba(255,193,7,0.9)";
                    highlight.style.zIndex = 999999;
                    const r = target.getBoundingClientRect();
                    highlight.style.left = r.left + (doc.defaultView.pageXOffset || 0) + "px";
                    highlight.style.top = r.top + (doc.defaultView.pageYOffset || 0) + "px";
                    highlight.style.width = r.width + "px";
                    highlight.style.height = r.height + "px";
                    doc.body.appendChild(highlight);
                }
                function mouseOutHandler(e) {
                    removeHighlight();
                }
                async function clickHandler(e) {
                    e.preventDefault();
                    e.stopPropagation();
                    const el = e.target;
                    const sel = generateUniqueSelector(doc, el);
                    if (onSelect) onSelect(sel);
                    if (!allowMultiple) close();
                }
                doc.addEventListener("mouseover", mouseOverHandler, true);
                doc.addEventListener("mouseout", mouseOutHandler, true);
                doc.addEventListener("click", clickHandler, true);
                iframe._inspectorHandlers = { mouseOverHandler, mouseOutHandler, clickHandler };
            } catch (err) {
                console.warn("Inspector attach failed", err && err.message);
            }
        }

        function detach() {
            try {
                const doc = iframe.contentDocument || iframe.contentWindow.document;
                if (!doc || !iframe._inspectorHandlers) return;
                const h = iframe._inspectorHandlers;
                doc.removeEventListener("mouseover", h.mouseOverHandler, true);
                doc.removeEventListener("mouseout", h.mouseOutHandler, true);
                doc.removeEventListener("click", h.clickHandler, true);
                delete iframe._inspectorHandlers;
                removeHighlight();
            } catch (e) {}
        }

        function close() {
            try {
                detach();
            } catch (e) {}
            if (overlay && overlay.parentNode) overlay.parentNode.removeChild(overlay);
        }

        stopBtn.onclick = () => close();
        iframe.addEventListener("load", () => setTimeout(attach, 50));
        return { close };
    }

    // CDP-based recording state (already declared at top of file)
    // let _recSession = null;
    let _targetControlWs = null;
    let _currentTargetId = null;

    // Connect to target control server
    function connectTargetControl() {
        if (_targetControlWs && _targetControlWs.readyState === WebSocket.OPEN) {
            return Promise.resolve(_targetControlWs);
        }

        return new Promise((resolve, reject) => {
            const ws = new WebSocket("ws://localhost:3300");

            ws.onopen = () => {
                console.log("[Recording] Connected to target control server");
                _targetControlWs = ws;
                resolve(ws);
            };

            ws.onerror = (err) => {
                console.error("[Recording] WebSocket error:", err);
                reject(new Error("Failed to connect to target control server"));
            };

            ws.onmessage = (event) => {
                try {
                    const msg = JSON.parse(event.data);
                    console.log("[Recording] Message:", msg.type);

                    if (msg.type === "recording-stopped" && msg.actions) {
                        // Convert actions to workflow steps
                        msg.actions.forEach((action) => {
                            let step;
                            switch (action.type) {
                                case "navigate":
                                    step = { action: "navigate", params: { url: action.url } };
                                    break;
                                case "click":
                                    step = {
                                        action: "click",
                                        params: action.selector
                                            ? { selector: action.selector }
                                            : { x: action.x, y: action.y }
                                    };
                                    break;
                                case "type":
                                    step = {
                                        action: "fillInput",
                                        params: { selector: action.selector, text: action.text }
                                    };
                                    break;
                                case "wait":
                                    if (action.duration > 500) {
                                        // Only add significant waits
                                        step = { action: "wait", params: { duration: action.duration } };
                                    }
                                    break;
                                default:
                                    console.log("[Recording] Skipping unsupported action:", action.type);
                            }

                            if (step) {
                                workflow.steps.push(step);
                            }
                        });

                        renderList();
                        alert(`Recording stopped. Captured ${msg.actions.length} actions.`);
                    }
                } catch (e) {
                    console.error("[Recording] Failed to parse message:", e);
                }
            };

            ws.onclose = () => {
                console.log("[Recording] WebSocket closed");
                _targetControlWs = null;
            };
        });
    }

    async function startRecording() {
        try {
            // Check if target is available
            const statusResp = await fetch("/api/recording/status");
            const status = await statusResp.json();

            if (!status.targetAvailable) {
                alert(
                    "Recording unavailable: No Chrome target available.\n\nPlease run a workflow or launch Chrome first."
                );
                return;
            }

            if (status.recording) {
                alert("Recording already in progress");
                return;
            }

            // Start recording
            const startResp = await fetch("/api/recording/start", { method: "POST" });
            const result = await startResp.json();

            if (!result.ok) {
                throw new Error(result.error || "Failed to start recording");
            }

            _recSession = { active: true, startTime: Date.now() };
            recBtn.textContent = "⏹ Stop Recording";
            recBtn.classList.add("recording");
            console.log("[Recording] Started successfully");

            // Start polling for events
            pollRecordingEvents();
        } catch (err) {
            alert("Failed to start recording: " + err.message);
            console.error("[Recording] Error:", err);
        }
    }

    async function stopRecording() {
        try {
            if (!_recSession) {
                alert("No recording in progress");
                return;
            }

            // Stop recording
            const stopResp = await fetch("/api/recording/stop", { method: "POST" });
            const result = await stopResp.json();

            if (!result.ok) {
                throw new Error(result.error || "Failed to stop recording");
            }

            _recSession = null;
            recBtn.textContent = "⏺ Start Recording";
            recBtn.classList.remove("recording");

            // Refresh display
            renderList();
            console.log("[Recording] Stopped");
        } catch (err) {
            alert("Failed to stop recording: " + err.message);
            console.error("[Recording] Error:", err);
        }
    }

    // Poll for new events during recording (real-time streaming)
    async function pollRecordingEvents() {
        if (!_recSession || !_recSession.active) {
            return;
        }

        try {
            const resp = await fetch("/api/recording/events");
            const result = await resp.json();

            if (result.events && result.events.length > 0) {
                console.log("[Recording] Received", result.events.length, "new events");

                result.events.forEach((event) => {
                    const action = eventToAction(event);
                    if (action) {
                        workflow.steps.push(action);
                    }
                });

                renderList(); // Refresh UI
            }
        } catch (err) {
            console.error("[Recording] Polling error:", err);
        }

        // Continue polling every 500ms while recording is active
        if (_recSession && _recSession.active) {
            setTimeout(pollRecordingEvents, 500);
        }
    }

    // Convert raw event from EventMonitor to workflow action
    function eventToAction(event) {
        switch (event.type) {
            case "navigation":
                return {
                    action: "navigate",
                    params: { url: event.url }
                };

            case "click":
                return {
                    action: "click",
                    params: {
                        selector: event.selector,
                        x: event.x,
                        y: event.y
                    }
                };

            case "input":
                return {
                    action: "fillInput",
                    params: {
                        selector: event.selector,
                        text: event.value
                    }
                };

            case "keypress":
                return {
                    action: "pressKey",
                    params: {
                        key: event.key,
                        code: event.code
                    }
                };

            default:
                console.log("[Recording] Unknown event type:", event.type);
                return null;
        }
    }

    if (recBtn) {
        recBtn.addEventListener("click", () => {
            if (!_recSession) startRecording();
            else stopRecording();
        });
    }

    // init
    (async function init() {
        // Load workflows list first
        await fetchWorkflowsList();

        const wf = await fetchWorkflow();
        if (wf) {
            workflow = wf;
            // Use displayName if available, otherwise use name without .json extension
            const displayName = workflow.displayName || (workflow.name || "unsaved").replace(/\.json$/i, "");
            workflowNameInput.value = displayName;

            // Restore browser size settings if saved
            if (workflow.browserWidth) {
                document.getElementById("browserWidth").value = workflow.browserWidth;
            }
            if (workflow.browserHeight) {
                document.getElementById("browserHeight").value = workflow.browserHeight;
            }
        }
        // ensure steps array
        workflow.steps = workflow.steps || [];
        if (workflow.steps.length === 0) {
            workflow.steps.push({ action: "placeholder", params: { note: "no actions yet" } });
        }

        // Restore saved state after loading workflows
        restoreState();
        renderList();
        setActive(0);
    })();

    // ===== Data Context Menu for Input Fields =====

    function enableDataContextMenu(inputElement) {
        inputElement.addEventListener("contextmenu", async (e) => {
            e.preventDefault();
            await showDataContextMenu(e.clientX, e.clientY, inputElement);
        });
    }

    async function showDataContextMenu(x, y, targetInput) {
        const menu = document.getElementById("dataContextMenu");
        if (!menu) return;

        // Load data sources if not already loaded
        if (availableDataSources.length === 0) {
            try {
                const response = await fetch("/api/datasources");
                const data = await response.json();
                availableDataSources = data.sources || [];
            } catch (err) {
                console.error("Failed to load data sources:", err);
            }
        }

        if (availableDataSources.length === 0) {
            menu.innerHTML = `
                <div class="context-menu-item disabled">No data sources available</div>
                <div class="context-menu-item" onclick="document.querySelectorAll('.tab')[1].click()">
                    Configure Data Sources →
                </div>
            `;
        } else {
            let html = '<div class="context-menu-header">Insert Data Reference</div>';

            for (const ds of availableDataSources) {
                html += `<div class="context-menu-item" data-action="select-datasource" data-name="${ds.name}">
                    📊 ${ds.name} <small>(${ds.type})</small>
                </div>`;
            }

            menu.innerHTML = html;

            // Add click handlers
            menu.querySelectorAll('[data-action="select-datasource"]').forEach((item) => {
                item.addEventListener("click", async () => {
                    const dsName = item.dataset.name;
                    await showDataSourceFields(dsName, targetInput);
                });
            });
        }

        // Position and show menu
        menu.style.left = x + "px";
        menu.style.top = y + "px";
        menu.classList.add("active");

        // Close menu on click outside
        const closeMenu = (e) => {
            if (!menu.contains(e.target)) {
                menu.classList.remove("active");
                document.removeEventListener("click", closeMenu);
            }
        };
        setTimeout(() => document.addEventListener("click", closeMenu), 100);
    }

    async function showDataSourceFields(dataSourceName, targetInput) {
        const menu = document.getElementById("dataContextMenu");

        // Try to get schema/structure from cache or query
        if (!dataContextCache[dataSourceName]) {
            try {
                const ds = availableDataSources.find((d) => d.name === dataSourceName);
                if (!ds) return;

                // For SQLite, try to get table structure
                if (ds.type === "sqlite") {
                    const tablesResp = await fetch(`/api/datasources/${dataSourceName}/query`, {
                        method: "POST",
                        headers: { "Content-Type": "application/json" },
                        body: JSON.stringify({
                            query: "SELECT name FROM sqlite_master WHERE type='table' ORDER BY name"
                        })
                    });
                    const tablesResult = await tablesResp.json();

                    if (tablesResult.success && tablesResult.rows.length > 0) {
                        const tables = {};
                        for (const row of tablesResult.rows) {
                            const tableName = row.name;
                            const schemaResp = await fetch(`/api/datasources/${dataSourceName}/query`, {
                                method: "POST",
                                headers: { "Content-Type": "application/json" },
                                body: JSON.stringify({ query: `PRAGMA table_info(${tableName})` })
                            });
                            const schemaResult = await schemaResp.json();
                            if (schemaResult.success) {
                                tables[tableName] = schemaResult.rows.map((col) => col.name);
                            }
                        }
                        dataContextCache[dataSourceName] = { type: "sqlite", tables };
                    }
                } else if (ds.type === "json") {
                    // For JSON, query root to see structure
                    const dataResp = await fetch(`/api/datasources/${dataSourceName}/query`, {
                        method: "POST",
                        headers: { "Content-Type": "application/json" },
                        body: JSON.stringify({ query: "" })
                    });
                    const dataResult = await dataResp.json();
                    if (dataResult.success && dataResult.rows.length > 0) {
                        const sample = dataResult.rows[0];
                        const fields = Object.keys(sample);
                        dataContextCache[dataSourceName] = { type: "json", fields };
                    }
                }
            } catch (err) {
                console.error("Failed to get data source schema:", err);
            }
        }

        const schema = dataContextCache[dataSourceName];
        let html = `<div class="context-menu-header">
            <span onclick="showDataContextMenu(${menu.style.left}, ${menu.style.top}, arguments[0])" style="cursor: pointer;">← Back</span>
            <span style="margin-left: 8px;">${dataSourceName}</span>
        </div>`;

        if (schema && schema.type === "sqlite" && schema.tables) {
            // Show tables and their columns
            for (const [tableName, columns] of Object.entries(schema.tables)) {
                html += `<div class="context-menu-item disabled" style="font-weight: 500;">Table: ${tableName}</div>`;
                for (const colName of columns) {
                    html += `<div class="context-menu-subitem" data-action="insert-ref" data-ref="{{${dataSourceName}.${tableName}.${colName}}}">
                        ${colName}
                    </div>`;
                }
            }
        } else if (schema && schema.type === "json" && schema.fields) {
            // Show JSON fields
            for (const field of schema.fields) {
                html += `<div class="context-menu-subitem" data-action="insert-ref" data-ref="{{${dataSourceName}.${field}}}">
                    ${field}
                </div>`;
            }
        } else {
            // Generic fallback - just allow referencing the data source
            html += `<div class="context-menu-item" data-action="insert-ref" data-ref="{{${dataSourceName}}}">
                Insert reference to ${dataSourceName}
            </div>`;
        }

        menu.innerHTML = html;

        // Add click handlers for inserting references
        menu.querySelectorAll('[data-action="insert-ref"]').forEach((item) => {
            item.addEventListener("click", () => {
                const ref = item.dataset.ref;
                insertDataReference(targetInput, ref);
                menu.classList.remove("active");
            });
        });
    }

    function insertDataReference(inputElement, reference) {
        // Insert the reference template at cursor position or append
        const cursorPos = inputElement.selectionStart || inputElement.value.length;
        const before = inputElement.value.substring(0, cursorPos);
        const after = inputElement.value.substring(cursorPos);
        inputElement.value = before + reference + after;

        // Move cursor after inserted text
        const newPos = cursorPos + reference.length;
        inputElement.setSelectionRange(newPos, newPos);
        inputElement.focus();
    }

    // ===== Data Sources Management =====
    let dataSources = [];
    let selectedDataSource = null;

    async function loadDataSources() {
        try {
            const response = await fetch("/api/datasources");
            const data = await response.json();
            dataSources = data.sources || [];
            renderDataSourcesList();
        } catch (err) {
            console.error("Failed to load data sources:", err);
            alert("Failed to load data sources: " + err.message);
        }
    }

    function renderDataSourcesList() {
        const listEl = document.getElementById("dataSourcesList");
        if (!listEl) return;

        if (dataSources.length === 0) {
            listEl.innerHTML =
                '<p style="color: #666; text-align: center; padding: 20px;">No data sources configured. Click "Add Data Source" to create one.</p>';
            return;
        }

        listEl.innerHTML = dataSources
            .map(
                (ds) => `
            <div class="datasource-item" data-name="${
                ds.name
            }" style="padding: 12px; border: 1px solid #ddd; margin-bottom: 8px; border-radius: 4px; cursor: pointer; display: flex; justify-content: space-between; align-items: center;">
                <div>
                    <strong>${ds.name}</strong>
                    <div style="font-size: 12px; color: #666;">Type: ${ds.type} ${
                        ds.connected ? "🟢 Connected" : "⚪ Not connected"
                    }</div>
                </div>
                <div style="display: flex; gap: 8px;">
                    <button class="test-datasource" data-name="${
                        ds.name
                    }" style="padding: 4px 8px; background: #17a2b8; color: white; border: none; border-radius: 3px; cursor: pointer;">Test</button>
                    <button class="delete-datasource" data-name="${
                        ds.name
                    }" style="padding: 4px 8px; background: #dc3545; color: white; border: none; border-radius: 3px; cursor: pointer;">Delete</button>
                </div>
            </div>
        `
            )
            .join("");

        // Add click handlers
        document.querySelectorAll(".datasource-item").forEach((item) => {
            item.addEventListener("click", (e) => {
                if (
                    !e.target.classList.contains("test-datasource") &&
                    !e.target.classList.contains("delete-datasource")
                ) {
                    selectDataSource(item.dataset.name);
                }
            });
        });

        document.querySelectorAll(".test-datasource").forEach((btn) => {
            btn.addEventListener("click", async (e) => {
                e.stopPropagation();
                await testDataSource(btn.dataset.name);
            });
        });

        document.querySelectorAll(".delete-datasource").forEach((btn) => {
            btn.addEventListener("click", async (e) => {
                e.stopPropagation();
                if (confirm(`Delete data source "${btn.dataset.name}"?`)) {
                    await deleteDataSource(btn.dataset.name);
                }
            });
        });
    }

    function selectDataSource(name) {
        selectedDataSource = dataSources.find((ds) => ds.name === name);
        renderDataSourceEditor();
        saveState();
    }

    function renderDataSourceEditor() {
        const editorEl = document.getElementById("dataSourceEditor");
        if (!editorEl) return;

        if (!selectedDataSource) {
            editorEl.innerHTML = '<p style="color: #666;">Select a data source to edit or create a new one.</p>';
            return;
        }

        const isJSON = selectedDataSource.type === "json";

        editorEl.innerHTML = `
            <div style="margin-bottom: 16px;">
                <h4 style="margin: 0 0 8px 0;">${selectedDataSource.name}</h4>
                <div style="font-size: 14px; color: #666;">Type: ${selectedDataSource.type}</div>
                <div style="font-size: 12px; color: #999;">Created: ${new Date(
                    selectedDataSource.createdAt
                ).toLocaleString()}</div>
            </div>
            ${
                isJSON
                    ? `
            <div id="addPropertySection" style="margin-top: 16px; border: 1px solid #4caf50; border-radius: 4px; padding: 12px; background: #f1f8f4;">
                <h4 style="margin: 0 0 12px 0; color: #2e7d32;">Add New Property</h4>
                <div style="display: grid; grid-template-columns: 2fr 2fr 1fr auto; gap: 8px; align-items: end;">
                    <div>
                        <label style="display: block; font-size: 12px; margin-bottom: 4px; color: #555;">Property Path</label>
                        <input id="newPropPath" type="text" placeholder="e.g., phone, data.email" style="width: 100%; padding: 8px; border: 1px solid #ccc; border-radius: 3px; font-family: monospace;" />
                    </div>
                    <div>
                        <label style="display: block; font-size: 12px; margin-bottom: 4px; color: #555;">Value</label>
                        <input id="newPropValue" type="text" placeholder="Enter value or JS expression" style="width: 100%; padding: 8px; border: 1px solid #ccc; border-radius: 3px;" />
                    </div>
                    <div>
                        <label style="display: block; font-size: 12px; margin-bottom: 4px; color: #555;">Type</label>
                        <select id="newPropType" style="width: 100%; padding: 8px; border: 1px solid #ccc; border-radius: 3px;">
                            <option value="string">String</option>
                            <option value="number">Number</option>
                            <option value="boolean">Boolean</option>
                            <option value="object">Object</option>
                            <option value="array">Array</option>
                        </select>
                    </div>
                    <button id="addPropBtn" style="padding: 8px 16px; background: #2e7d32; color: white; border: none; border-radius: 3px; cursor: pointer; white-space: nowrap;">Add Property</button>
                </div>
                <div style="margin-top: 8px;">
                    <label style="display: flex; align-items: center; gap: 6px; font-size: 13px; color: #555; cursor: pointer;">
                        <input type="checkbox" id="newPropEvalJs" style="cursor: pointer;" />
                        Evaluate as JavaScript (e.g., <code style="background: #e8f5e9; padding: 2px 4px; border-radius: 2px;">new Date().toISOString()</code>)
                    </label>
                </div>
                <div id="addPropResults" style="margin-top: 8px;"></div>
            </div>
            <div id="editPropertySection" style="margin-top: 16px; border: 1px solid #2196f3; border-radius: 4px; padding: 12px; background: #f1f7fc;">
                <h4 style="margin: 0 0 12px 0; color: #1565c0;">Query & Edit Property</h4>
                <div style="display: grid; grid-template-columns: 1fr auto; gap: 8px; margin-bottom: 12px;">
                    <input id="queryPropPath" type="text" placeholder="Enter property path (e.g., phone, data.email)" style="padding: 8px; border: 1px solid #ccc; border-radius: 3px; font-family: monospace;" />
                    <button id="queryPropBtn" style="padding: 8px 16px; background: #1976d2; color: white; border: none; border-radius: 3px; cursor: pointer;">Query</button>
                </div>
                <div id="propValueSection" style="display: none;">
                    <label style="display: block; font-size: 12px; margin-bottom: 4px; color: #555;">Current Value</label>
                    <div style="display: grid; grid-template-columns: 2fr 1fr auto; gap: 8px; align-items: end;">
                        <input id="propValue" type="text" placeholder="Value will appear here" style="padding: 8px; border: 1px solid #ccc; border-radius: 3px;" />
                        <select id="propType" style="padding: 8px; border: 1px solid #ccc; border-radius: 3px;">
                            <option value="string">String</option>
                            <option value="number">Number</option>
                            <option value="boolean">Boolean</option>
                            <option value="object">Object</option>
                            <option value="array">Array</option>
                        </select>
                        <button id="updatePropBtn" style="padding: 8px 16px; background: #1976d2; color: white; border: none; border-radius: 3px; cursor: pointer;">Update</button>
                    </div>
                    <div style="margin-top: 8px;">
                        <label style="display: flex; align-items: center; gap: 6px; font-size: 13px; color: #555; cursor: pointer;">
                            <input type="checkbox" id="propEvalJs" style="cursor: pointer;" />
                            Evaluate as JavaScript
                        </label>
                    </div>
                </div>
                <div id="editPropResults\" style="margin-top: 8px;"></div>
            </div>
            <div id="triggersSection" style="margin-top: 16px; border: 1px solid #9c27b0; border-radius: 4px; padding: 12px; background: #f3e5f5;">
                <h4 style="margin: 0 0 12px 0; color: #7b1fa2;">Triggers</h4>
                <p style="font-size: 12px; color: #666; margin: 0 0 12px 0;">Automatically update properties when another property changes</p>
                <div id="triggersList" style="margin-bottom: 12px;"></div>
                <div style="border-top: 1px solid #ce93d8; padding-top: 12px;">
                    <div style="display: grid; grid-template-columns: 1fr 1fr 2fr 1fr auto; gap: 8px; align-items: end;">
                        <div>
                            <label style="display: block; font-size: 12px; margin-bottom: 4px; color: #555;">Watch Property</label>
                            <input id="triggerWatch" type="text" placeholder="phone" style="width: 100%; padding: 8px; border: 1px solid #ccc; border-radius: 3px; font-family: monospace; font-size: 13px;" />
                        </div>
                        <div>
                            <label style="display: block; font-size: 12px; margin-bottom: 4px; color: #555;">Set Property</label>
                            <input id="triggerSet" type="text" placeholder="phoneUpdated" style="width: 100%; padding: 8px; border: 1px solid #ccc; border-radius: 3px; font-family: monospace; font-size: 13px;" />
                        </div>
                        <div>
                            <label style="display: block; font-size: 12px; margin-bottom: 4px; color: #555;">Value</label>
                            <input id="triggerValue" type="text" placeholder="new Date().toISOString()" style="width: 100%; padding: 8px; border: 1px solid #ccc; border-radius: 3px; font-size: 13px;" />
                        </div>
                        <div>
                            <label style="display: block; font-size: 12px; margin-bottom: 4px; color: #555;">Type</label>
                            <select id="triggerType" style="width: 100%; padding: 8px; border: 1px solid #ccc; border-radius: 3px;">
                                <option value="string">String</option>
                                <option value="number">Number</option>
                            </select>
                        </div>
                        <button id="addTriggerBtn" style="padding: 8px 16px; background: #9c27b0; color: white; border: none; border-radius: 3px; cursor: pointer; white-space: nowrap;">Add</button>
                    </div>
                    <div style="margin-top: 8px;">
                        <label style="display: flex; align-items: center; gap: 6px; font-size: 13px; color: #555; cursor: pointer;">
                            <input type="checkbox" id="triggerEvalJs" style="cursor: pointer;" checked />
                            Evaluate as JavaScript
                        </label>
                    </div>
                </div>
                <div id="triggerResults" style="margin-top: 8px;"></div>
            </div>
            `
                    : `
            <div id="sqliteManagement" style="margin-top: 16px;">
                <!-- Table Management Section -->
                <div style="border: 1px solid #4caf50; border-radius: 4px; padding: 12px; background: #f1f8f4; margin-bottom: 16px;">
                    <h4 style="margin: 0 0 12px 0; color: #2e7d32;">Create New Table</h4>
                    <div style="display: grid; gap: 8px;">
                        <input id="newTableName" type="text" placeholder="Table name" style="padding: 8px; border: 1px solid #ccc; border-radius: 3px;" />
                        <div id="columnsContainer">
                            <div class="column-def" style="display: grid; grid-template-columns: 2fr 2fr 1fr auto auto auto; gap: 4px; margin-bottom: 4px;">
                                <input type="text" placeholder="Column name" class="col-name" style="padding: 6px; border: 1px solid #ccc; border-radius: 3px;" />
                                <select class="col-type" style="padding: 6px; border: 1px solid #ccc; border-radius: 3px;">
                                    <option value="TEXT">TEXT</option>
                                    <option value="INTEGER">INTEGER</option>
                                    <option value="REAL">REAL</option>
                                    <option value="BLOB">BLOB</option>
                                </select>
                                <input type="text" placeholder="Default" class="col-default" style="padding: 6px; border: 1px solid #ccc; border-radius: 3px; font-size: 12px;" />
                                <label style="display: flex; align-items: center; gap: 2px; font-size: 12px;"><input type="checkbox" class="col-primary" />PK</label>
                                <label style="display: flex; align-items: center; gap: 2px; font-size: 12px;"><input type="checkbox" class="col-notnull" />NOT NULL</label>
                                <button class="remove-column" style="padding: 4px 8px; background: #f44336; color: white; border: none; border-radius: 3px; cursor: pointer; font-size: 12px; display: none;">×</button>
                            </div>
                        </div>
                        <button id="addColumnDef" style="padding: 6px 12px; background: #1976d2; color: white; border: none; border-radius: 3px; cursor: pointer; width: fit-content;">+ Add Column</button>
                        <button id="createTableBtn" style="padding: 8px 16px; background: #2e7d32; color: white; border: none; border-radius: 3px; cursor: pointer; width: fit-content;">Create Table</button>
                    </div>
                    <div id="createTableResults" style="margin-top: 8px;"></div>
                </div>

                <!-- Tables List -->
                <div style="border: 1px solid #2196f3; border-radius: 4px; padding: 12px; background: #f1f7fc; margin-bottom: 16px;">
                    <div style="display: flex; justify-content: space-between; align-items: center; margin-bottom: 12px;">
                        <h4 style="margin: 0; color: #1565c0;">Tables</h4>
                        <button id="refreshTables" style="padding: 6px 12px; background: #1976d2; color: white; border: none; border-radius: 3px; cursor: pointer;">Refresh</button>
                    </div>
                    <div id="tablesList" style="min-height: 50px;">Loading...</div>
                </div>

                <!-- Selected Table Details -->
                <div id="tableDetails" style="display: none; border: 1px solid #ff9800; border-radius: 4px; padding: 12px; background: #fff3e0; margin-bottom: 16px;">
                    <h4 style="margin: 0 0 12px 0; color: #e65100;">Table: <span id="selectedTableName"></span></h4>
                    
                    <!-- Table Schema -->
                    <div style="margin-bottom: 16px;">
                        <h5 style="margin: 0 0 8px 0;">Schema</h5>
                        <div id="tableSchema" style="background: white; padding: 8px; border-radius: 3px; font-family: monospace; font-size: 12px;"></div>
                    </div>

                    <!-- Add Column Form -->
                    <div style="margin-bottom: 16px; border-top: 1px solid #ffb74d; padding-top: 12px;">
                        <h5 style="margin: 0 0 8px 0;">Add Column</h5>
                        <div style="display: grid; grid-template-columns: 2fr 2fr 1fr auto auto; gap: 4px; align-items: end;">
                            <input id="addColName" type="text" placeholder="Column name" style="padding: 6px; border: 1px solid #ccc; border-radius: 3px;" />
                            <select id="addColType" style="padding: 6px; border: 1px solid #ccc; border-radius: 3px;">
                                <option value="TEXT">TEXT</option>
                                <option value="INTEGER">INTEGER</option>
                                <option value="REAL">REAL</option>
                                <option value="BLOB">BLOB</option>
                            </select>
                            <input id="addColDefault" type="text" placeholder="Default" style="padding: 6px; border: 1px solid #ccc; border-radius: 3px; font-size: 12px;" />
                            <label style="display: flex; align-items: center; gap: 2px; font-size: 12px;"><input type="checkbox" id="addColNotNull" />NOT NULL</label>
                            <button id="addColumnBtn" style="padding: 6px 12px; background: #ff9800; color: white; border: none; border-radius: 3px; cursor: pointer;">Add</button>
                        </div>
                        <div id="addColumnResults" style="margin-top: 8px;"></div>
                    </div>

                    <!-- Table Data -->
                    <div>
                        <div style="display: flex; justify-content: space-between; align-items: center; margin-bottom: 8px;">
                            <h5 style="margin: 0;">Data</h5>
                            <div style="display: flex; gap: 8px;">
                                <button id="addRowBtn" style="padding: 4px 12px; background: #4caf50; color: white; border: none; border-radius: 3px; cursor: pointer; font-size: 12px;">+ Add Row</button>
                                <button id="refreshData" style="padding: 4px 12px; background: #2196f3; color: white; border: none; border-radius: 3px; cursor: pointer; font-size: 12px;">Refresh</button>
                            </div>
                        </div>
                        <div id="tableData" style="background: white; padding: 8px; border-radius: 3px; max-height: 400px; overflow: auto;"></div>
                        <div id="dataPagination" style="margin-top: 8px; display: flex; justify-content: space-between; align-items: center; font-size: 12px;"></div>
                    </div>
                </div>

                <!-- Test Query Section -->
                <div style="border: 1px solid #9c27b0; border-radius: 4px; padding: 12px; background: #f3e5f5;">
                    <h4 style="margin: 0 0 12px 0; color: #7b1fa2;">Test Query</h4>
                    <textarea id="testQuery" placeholder="Enter SQL query" style="width: 100%; height: 100px; padding: 8px; border: 1px solid #ccc; border-radius: 3px; font-family: monospace;"></textarea>
                    <button id="runQuery" style="margin-top: 8px; padding: 8px 16px; background: #9c27b0; color: white; border: none; border-radius: 3px; cursor: pointer;">Run Query</button>
                    <div id="queryResults" style="margin-top: 16px;"></div>
                </div>
            </div>
            `
            }
            </div>
        `;

        // JSON property management handlers
        if (selectedDataSource.type === "json") {
            const addPropBtn = document.getElementById("addPropBtn");
            if (addPropBtn) {
                addPropBtn.addEventListener("click", addProperty);
            }

            const queryPropBtn = document.getElementById("queryPropBtn");
            if (queryPropBtn) {
                queryPropBtn.addEventListener("click", queryProperty);
            }

            const updatePropBtn = document.getElementById("updatePropBtn");
            if (updatePropBtn) {
                updatePropBtn.addEventListener("click", updateProperty);
            }

            const addTriggerBtn = document.getElementById("addTriggerBtn");
            if (addTriggerBtn) {
                addTriggerBtn.addEventListener("click", addTrigger);
            }

            // Load triggers
            loadTriggers();

            // Load and display full JSON
            loadFullJson();

            // Add usage examples box
            addUsageExamples();
        } else {
            // SQL sources have Test Query section and table management
            const runQueryBtn = document.getElementById("runQuery");
            if (runQueryBtn) {
                runQueryBtn.addEventListener("click", runTestQuery);
            }

            // Initialize SQLite management
            initializeSQLiteManagement();

            // Add usage examples box
            addUsageExamples();
        }
    }

    function toSlug(text) {
        return text
            .toLowerCase()
            .replace(/[^a-z0-9]+/g, "-")
            .replace(/^-+|-+$/g, "");
    }

    function addUsageExamples() {
        const editorEl = document.getElementById("dataSourceEditor");
        if (!editorEl) return;

        const isJSON = selectedDataSource.type === "json";
        const slug = toSlug(selectedDataSource.name);
        const usageBox = document.createElement("div");
        usageBox.style.cssText =
            "margin: 16px 0; padding: 0; background: #e3f2fd; border: 1px solid #2196f3; border-radius: 4px;";
        usageBox.innerHTML = `
            <div style="padding: 12px; cursor: pointer; display: flex; justify-content: space-between; align-items: center;" onclick="this.nextElementSibling.style.display = this.nextElementSibling.style.display === 'none' ? 'block' : 'none'; this.querySelector('span').textContent = this.nextElementSibling.style.display === 'none' ? '▶' : '▼';">
                <h4 style="margin: 0; color: #1565c0; font-size: 14px;">📘 Usage Examples</h4>
                <span style="color: #1565c0; font-size: 18px; user-select: none;">▶</span>
            </div>
            <div style="display: none; padding: 0 12px 12px 12px;">
                <div style="margin-bottom: 12px; padding: 8px; background: #bbdefb; border-radius: 3px; font-size: 13px;">
                    <div style="margin-bottom: 4px;"><strong style="color: #0d47a1;">Display Name:</strong> <span style="color: #555;">${
                        selectedDataSource.name
                    }</span></div>
                    <div><strong style="color: #0d47a1;">Identifier (slug):</strong> <code style="background: white; padding: 2px 6px; border-radius: 2px; color: #d32f2f;">${slug}</code></div>
                </div>
                <div style="font-size: 13px; margin-bottom: 8px;">
                    <strong>Query data in an action:</strong>
                    <pre style="background: white; padding: 8px; border-radius: 3px; margin: 4px 0; overflow-x: auto; font-size: 12px;">{
  "action": "queryData",
  "params": {
    "dataSource": "${slug}",
    "query": "${isJSON ? "phone" : "SELECT * FROM table"}",
    "storeAs": "myData"
  }
}</pre>
                </div>
                <div style="font-size: 13px; margin-bottom: 8px;">
                    <strong>Use queried data:</strong>
                    <pre style="background: white; padding: 8px; border-radius: 3px; margin: 4px 0; overflow-x: auto; font-size: 12px;">{
  "action": "type",
  "params": {
    "selector": "#phoneInput",
    "text": "{{${slug}.phone}}"
  }
}</pre>
                </div>
                <div style="font-size: 13px;">
                    <strong>API call:</strong>
                    <pre style="background: white; padding: 8px; border-radius: 3px; margin: 4px 0; overflow-x: auto; font-size: 12px;">POST /api/datasources/${slug}/set-property
{ "path": "${isJSON ? "phone" : "N/A"}", "value": "555-1234", "type": "string" }</pre>
                </div>
                <div id="queryExample" style="margin-top: 8px; display: none;"></div>
            </div>
        `;

        // Insert after the header section
        const header = editorEl.querySelector("div");
        if (header && header.nextSibling) {
            editorEl.insertBefore(usageBox, header.nextSibling);
        } else {
            editorEl.appendChild(usageBox);
        }
    }

    async function loadFullJson() {
        const editorEl = document.getElementById("dataSourceEditor");
        if (!editorEl) return;

        // Fetch the JSON first
        let jsonData = "Loading...";
        let hasError = false;

        try {
            const response = await fetch(`/api/datasources/${encodeURIComponent(selectedDataSource.name)}/query`, {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({ query: "" })
            });
            const result = await response.json();

            if (result.success && result.rows && result.rows.length > 0) {
                jsonData = JSON.stringify(result.rows[0], null, 2);
            } else {
                jsonData = "Error: " + (result.error || "No data available");
                hasError = true;
            }
        } catch (err) {
            console.error("Failed to load full JSON:", err);
            jsonData = "Error loading JSON: " + err.message;
            hasError = true;
        }

        // Create and insert the full JSON viewer at the top
        const header = editorEl.querySelector("div");
        const jsonViewer = document.createElement("div");
        jsonViewer.style.cssText =
            "margin-bottom: 16px; border: 1px solid #607d8b; border-radius: 4px; background: #eceff1;";
        jsonViewer.innerHTML = `
            <div style="padding: 12px; cursor: pointer; display: flex; justify-content: space-between; align-items: center;" onclick="this.nextElementSibling.style.display = this.nextElementSibling.style.display === 'none' ? 'block' : 'none'; this.querySelector('span').textContent = this.nextElementSibling.style.display === 'none' ? '▶' : '▼';">
                <h4 style="margin: 0; color: #37474f; font-size: 14px;">📄 Full JSON Object</h4>
                <span style="color: #37474f; font-size: 18px; user-select: none;">▶</span>
            </div>
            <div style="display: none; padding: 0 12px 12px 12px; max-height: 400px; overflow: auto;">
                <pre style="background: #263238; color: ${
                    hasError ? "#f44336" : "#fff"
                }; padding: 12px; border-radius: 4px; margin: 0; font-size: 13px; font-family: 'Consolas', 'Monaco', monospace; overflow-x: auto; line-height: 1.5;">${jsonData}</pre>
            </div>
        `;

        if (header && header.nextSibling) {
            editorEl.insertBefore(jsonViewer, header.nextSibling);
        } else {
            editorEl.appendChild(jsonViewer);
        }
    }

    async function loadTriggers() {
        try {
            const response = await fetch(`/api/datasources/${selectedDataSource.name}/triggers`);
            const data = await response.json();
            renderTriggers(data.triggers || []);
        } catch (err) {
            console.error("Failed to load triggers:", err);
        }
    }

    function renderTriggers(triggers) {
        const listEl = document.getElementById("triggersList");
        if (!listEl) return;

        if (triggers.length === 0) {
            listEl.innerHTML = '<p style="color: #999; font-size: 13px; margin: 0;">No triggers configured</p>';
            return;
        }

        listEl.innerHTML = triggers
            .map(
                (trigger, index) => `
            <div style="display: flex; align-items: center; gap: 8px; padding: 8px; background: white; border: 1px solid #ce93d8; border-radius: 3px; margin-bottom: 4px;">
                <div style="flex: 1; font-size: 13px; font-family: monospace;">
                    <strong>${trigger.watchProperty}</strong> → <strong>${trigger.setProperty}</strong> = 
                    ${
                        trigger.evaluateJs
                            ? '<code style="background: #f3e5f5; padding: 2px 4px; border-radius: 2px;">' +
                              trigger.setValue +
                              "</code>"
                            : '"' + trigger.setValue + '"'
                    }
                </div>
                <button onclick="deleteTrigger(${index})" style="padding: 4px 8px; background: #f44336; color: white; border: none; border-radius: 3px; cursor: pointer; font-size: 12px;">Delete</button>
            </div>
        `
            )
            .join("");
    }

    async function addTrigger() {
        const watchProperty = document.getElementById("triggerWatch").value.trim();
        const setProperty = document.getElementById("triggerSet").value.trim();
        const setValue = document.getElementById("triggerValue").value;
        const setType = document.getElementById("triggerType").value;
        const evaluateJs = document.getElementById("triggerEvalJs").checked;
        const resultsEl = document.getElementById("triggerResults");

        if (!watchProperty || !setProperty) {
            resultsEl.innerHTML =
                '<div style="padding: 8px; background: #fff3cd; border: 1px solid #ffc107; border-radius: 3px; font-size: 14px;">\u26a0\ufe0f Please enter both properties</div>';
            return;
        }

        try {
            const response = await fetch(`/api/datasources/${selectedDataSource.name}/triggers`, {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({ watchProperty, setProperty, setValue, setType, evaluateJs })
            });
            const result = await response.json();

            if (result.success) {
                resultsEl.innerHTML =
                    '<div style="padding: 8px; background: #d4edda; border: 1px solid #c3e6cb; border-radius: 3px; font-size: 14px;">\u2705 Trigger added successfully</div>';
                document.getElementById("triggerWatch").value = "";
                document.getElementById("triggerSet").value = "";
                document.getElementById("triggerValue").value = "";
                renderTriggers(result.triggers);
                setTimeout(() => {
                    resultsEl.innerHTML = "";
                }, 3000);
            } else {
                resultsEl.innerHTML = `<div style="padding: 8px; background: #f8d7da; border: 1px solid #f5c6cb; border-radius: 3px; font-size: 14px;">\u274c ${result.error}</div>`;
            }
        } catch (err) {
            resultsEl.innerHTML = `<div style="padding: 8px; background: #f8d7da; border: 1px solid #f5c6cb; border-radius: 3px; font-size: 14px;">\u274c ${err.message}</div>`;
        }
    }

    window.deleteTrigger = async function (index) {
        if (!confirm("Delete this trigger?")) return;

        try {
            const response = await fetch(`/api/datasources/${selectedDataSource.name}/triggers/${index}`, {
                method: "DELETE"
            });
            const result = await response.json();

            if (result.success) {
                renderTriggers(result.triggers);
            }
        } catch (err) {
            alert(`Failed to delete trigger: ${err.message}`);
        }
    };

    async function addProperty() {
        const path = document.getElementById("newPropPath").value.trim();
        const value = document.getElementById("newPropValue").value;
        const type = document.getElementById("newPropType").value;
        const evaluateJs = document.getElementById("newPropEvalJs").checked;
        const resultsEl = document.getElementById("addPropResults");

        if (!path) {
            resultsEl.innerHTML =
                '<div style="padding: 8px; background: #fff3cd; border: 1px solid #ffc107; border-radius: 3px; font-size: 14px;">⚠️ Please enter a property path</div>';
            return;
        }

        try {
            const response = await fetch(`/api/datasources/${selectedDataSource.name}/set-property`, {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({ path, value, type, evaluateJs })
            });
            const result = await response.json();

            if (result.success) {
                resultsEl.innerHTML =
                    '<div style="padding: 8px; background: #d4edda; border: 1px solid #c3e6cb; border-radius: 3px; font-size: 14px;">✅ Property added successfully</div>';
                document.getElementById("newPropPath").value = "";
                document.getElementById("newPropValue").value = "";
                setTimeout(() => {
                    resultsEl.innerHTML = "";
                }, 3000);
            } else {
                resultsEl.innerHTML = `<div style="padding: 8px; background: #f8d7da; border: 1px solid #f5c6cb; border-radius: 3px; font-size: 14px;">❌ ${result.error}</div>`;
            }
        } catch (err) {
            resultsEl.innerHTML = `<div style="padding: 8px; background: #f8d7da; border: 1px solid #f5c6cb; border-radius: 3px; font-size: 14px;">❌ ${err.message}</div>`;
        }
    }

    async function queryProperty() {
        const path = document.getElementById("queryPropPath").value.trim();
        const resultsEl = document.getElementById("editPropResults");
        const valueSection = document.getElementById("propValueSection");

        try {
            const response = await fetch(`/api/datasources/${selectedDataSource.name}/query`, {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({ query: path })
            });
            const result = await response.json();

            if (result.success && result.rows.length > 0) {
                const value = result.rows[0];

                // If path is empty, show full JSON in textarea
                if (!path) {
                    valueSection.style.display = "none";
                    resultsEl.innerHTML = `
                        <div style="padding: 8px; background: #d4edda; border: 1px solid #c3e6cb; border-radius: 3px; font-size: 14px; margin-bottom: 8px;">
                            ✅ Full JSON object (read-only)
                        </div>
                        <textarea readonly style="width: 100%; height: 300px; padding: 8px; border: 1px solid #ccc; border-radius: 3px; font-family: monospace; font-size: 13px; background: #f9f9f9;">${JSON.stringify(
                            value,
                            null,
                            2
                        )}</textarea>
                    `;
                    return;
                }

                const propValueInput = document.getElementById("propValue");
                const propTypeSelect = document.getElementById("propType");

                // Determine type and display value
                let displayValue = value;
                let detectedType = "string";

                if (typeof value === "number") {
                    detectedType = "number";
                } else if (typeof value === "boolean") {
                    detectedType = "boolean";
                } else if (Array.isArray(value)) {
                    detectedType = "array";
                    displayValue = JSON.stringify(value, null, 2);
                } else if (typeof value === "object" && value !== null) {
                    detectedType = "object";
                    displayValue = JSON.stringify(value, null, 2);
                }

                propValueInput.value = displayValue;
                propTypeSelect.value = detectedType;
                valueSection.style.display = "block";
                resultsEl.innerHTML =
                    '<div style="padding: 8px; background: #d4edda; border: 1px solid #c3e6cb; border-radius: 3px; font-size: 14px;">✅ Property found</div>';

                // Show action example
                showQueryExample(path);

                setTimeout(() => {
                    resultsEl.innerHTML = "";
                }, 2000);
            } else {
                valueSection.style.display = "none";
                resultsEl.innerHTML =
                    '<div style="padding: 8px; background: #f8d7da; border: 1px solid #f5c6cb; border-radius: 3px; font-size: 14px;">❌ Property not found</div>';
            }
        } catch (err) {
            valueSection.style.display = "none";
            resultsEl.innerHTML = `<div style="padding: 8px; background: #f8d7da; border: 1px solid #f5c6cb; border-radius: 3px; font-size: 14px;">❌ ${err.message}</div>`;
        }
    }

    async function updateProperty() {
        const path = document.getElementById("queryPropPath").value.trim();
        const value = document.getElementById("propValue").value;
        const type = document.getElementById("propType").value;
        const evaluateJs = document.getElementById("propEvalJs").checked;
        const resultsEl = document.getElementById("editPropResults");

        try {
            const response = await fetch(`/api/datasources/${selectedDataSource.name}/set-property`, {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({ path, value, type, evaluateJs })
            });
            const result = await response.json();

            if (result.success) {
                resultsEl.innerHTML =
                    '<div style="padding: 8px; background: #d4edda; border: 1px solid #c3e6cb; border-radius: 3px; font-size: 14px;">✅ Property updated successfully</div>';
                setTimeout(() => {
                    resultsEl.innerHTML = "";
                }, 3000);
            } else {
                resultsEl.innerHTML = `<div style="padding: 8px; background: #f8d7da; border: 1px solid #f5c6cb; border-radius: 3px; font-size: 14px;">❌ ${result.error}</div>`;
            }
        } catch (err) {
            resultsEl.innerHTML = `<div style="padding: 8px; background: #f8d7da; border: 1px solid #f5c6cb; border-radius: 3px; font-size: 14px;">❌ ${err.message}</div>`;
        }
    }

    async function testDataSource(name) {
        try {
            const response = await fetch(`/api/datasources/${name}/test`, { method: "POST" });
            const result = await response.json();
            if (result.success) {
                alert(`Connection successful for "${name}"`);
            } else {
                alert(`Connection failed: ${result.error || "Unknown error"}`);
            }
        } catch (err) {
            alert(`Test failed: ${err.message}`);
        }
    }

    function showQueryExample(query) {
        const exampleEl = document.getElementById("queryExample");
        if (!exampleEl) return;

        const isJSON = selectedDataSource.type === "json";
        const slug = toSlug(selectedDataSource.name);
        exampleEl.style.display = "block";
        exampleEl.innerHTML = `
            <div style="border-top: 1px solid #90caf9; padding-top: 8px;">
                <strong style="font-size: 13px; color: #1565c0;">Example with query "<code style="background: white; padding: 2px 4px; border-radius: 2px;">${query}</code>" on "<code style="background: white; padding: 2px 4px; border-radius: 2px; color: #d32f2f;">${slug}</code>":</strong>
                <pre style="background: white; padding: 8px; border-radius: 3px; margin: 4px 0; overflow-x: auto; font-size: 12px;">{
  "action": "queryData",
  "params": {
    "dataSource": "${slug}",
    "query": "${query}",
    "storeAs": "myData"
  }
}</pre>
            </div>
        `;
    }

    async function deleteDataSource(name) {
        try {
            const response = await fetch(`/api/datasources/${name}`, { method: "DELETE" });
            const result = await response.json();
            if (result.success) {
                await loadDataSources();
                selectedDataSource = null;
                renderDataSourceEditor();
                saveState();
            } else {
                alert(`Delete failed: ${result.error || "Unknown error"}`);
            }
        } catch (err) {
            alert(`Delete failed: ${err.message}`);
        }
    }

    // SQLite Management Functions
    let currentTable = null;
    let currentOffset = 0;
    const PAGE_SIZE = 50;

    async function initializeSQLiteManagement() {
        // Set up table creation
        const addColumnDefBtn = document.getElementById("addColumnDef");
        if (addColumnDefBtn) {
            addColumnDefBtn.addEventListener("click", () => {
                const container = document.getElementById("columnsContainer");
                const newCol = document.createElement("div");
                newCol.className = "column-def";
                newCol.style.cssText =
                    "display: grid; grid-template-columns: 2fr 2fr 1fr auto auto auto; gap: 4px; margin-bottom: 4px;";
                newCol.innerHTML = `
                    <input type="text" placeholder="Column name" class="col-name" style="padding: 6px; border: 1px solid #ccc; border-radius: 3px;" />
                    <select class="col-type" style="padding: 6px; border: 1px solid #ccc; border-radius: 3px;">
                        <option value="TEXT">TEXT</option>
                        <option value="INTEGER">INTEGER</option>
                        <option value="REAL">REAL</option>
                        <option value="BLOB">BLOB</option>
                    </select>
                    <input type="text" placeholder="Default" class="col-default" style="padding: 6px; border: 1px solid #ccc; border-radius: 3px; font-size: 12px;" />
                    <label style="display: flex; align-items: center; gap: 2px; font-size: 12px;"><input type="checkbox" class="col-primary" />PK</label>
                    <label style="display: flex; align-items: center; gap: 2px; font-size: 12px;"><input type="checkbox" class="col-notnull" />NOT NULL</label>
                    <button class="remove-column" style="padding: 4px 8px; background: #f44336; color: white; border: none; border-radius: 3px; cursor: pointer; font-size: 12px;">×</button>
                `;
                container.appendChild(newCol);
                newCol.querySelector(".remove-column").addEventListener("click", () => newCol.remove());
                updateRemoveButtons();
            });
        }

        const createTableBtn = document.getElementById("createTableBtn");
        if (createTableBtn) {
            createTableBtn.addEventListener("click", createTable);
        }

        const refreshTablesBtn = document.getElementById("refreshTables");
        if (refreshTablesBtn) {
            refreshTablesBtn.addEventListener("click", loadTables);
        }

        const addColumnBtn = document.getElementById("addColumnBtn");
        if (addColumnBtn) {
            addColumnBtn.addEventListener("click", addColumnToTable);
        }

        const refreshDataBtn = document.getElementById("refreshData");
        if (refreshDataBtn) {
            refreshDataBtn.addEventListener("click", () => loadTableData(currentTable));
        }

        const addRowBtn = document.getElementById("addRowBtn");
        if (addRowBtn) {
            addRowBtn.addEventListener("click", showAddRowForm);
        }

        // Load tables
        loadTables();
    }

    function updateRemoveButtons() {
        const columns = document.querySelectorAll(".column-def");
        columns.forEach((col, idx) => {
            const removeBtn = col.querySelector(".remove-column");
            if (removeBtn) {
                removeBtn.style.display = columns.length > 1 ? "block" : "none";
            }
        });
    }

    async function createTable() {
        const tableName = document.getElementById("newTableName").value.trim();
        const resultsEl = document.getElementById("createTableResults");

        if (!tableName) {
            resultsEl.innerHTML =
                '<div style="padding: 8px; background: #fff3cd; border: 1px solid #ffc107; border-radius: 3px; font-size: 14px;">⚠️ Please enter a table name</div>';
            return;
        }

        const columnDefs = Array.from(document.querySelectorAll(".column-def"))
            .map((col) => {
                const name = col.querySelector(".col-name").value.trim();
                const type = col.querySelector(".col-type").value;
                const defaultVal = col.querySelector(".col-default").value.trim();
                const primary = col.querySelector(".col-primary").checked;
                const notNull = col.querySelector(".col-notnull").checked;

                if (!name) return null;

                return {
                    name,
                    type,
                    default: defaultVal || undefined,
                    primary,
                    notNull
                };
            })
            .filter((col) => col !== null);

        if (columnDefs.length === 0) {
            resultsEl.innerHTML =
                '<div style="padding: 8px; background: #fff3cd; border: 1px solid #ffc107; border-radius: 3px; font-size: 14px;">⚠️ Please add at least one column</div>';
            return;
        }

        try {
            const response = await fetch(`/api/datasources/${selectedDataSource.name}/sqlite/create-table`, {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({ table: tableName, columns: columnDefs, ifNotExists: true })
            });
            const result = await response.json();

            if (result.success) {
                resultsEl.innerHTML =
                    '<div style="padding: 8px; background: #d4edda; border: 1px solid #c3e6cb; border-radius: 3px; font-size: 14px;">✅ Table created successfully</div>';
                document.getElementById("newTableName").value = "";
                document.getElementById("columnsContainer").innerHTML = `
                    <div class="column-def" style="display: grid; grid-template-columns: 2fr 2fr 1fr auto auto auto; gap: 4px; margin-bottom: 4px;">
                        <input type="text" placeholder="Column name" class="col-name" style="padding: 6px; border: 1px solid #ccc; border-radius: 3px;" />
                        <select class="col-type" style="padding: 6px; border: 1px solid #ccc; border-radius: 3px;">
                            <option value="TEXT">TEXT</option>
                            <option value="INTEGER">INTEGER</option>
                            <option value="REAL">REAL</option>
                            <option value="BLOB">BLOB</option>
                        </select>
                        <input type="text" placeholder="Default" class="col-default" style="padding: 6px; border: 1px solid #ccc; border-radius: 3px; font-size: 12px;" />
                        <label style="display: flex; align-items: center; gap: 2px; font-size: 12px;"><input type="checkbox" class="col-primary" />PK</label>
                        <label style="display: flex; align-items: center; gap: 2px; font-size: 12px;"><input type="checkbox" class="col-notnull" />NOT NULL</label>
                        <button class="remove-column" style="padding: 4px 8px; background: #f44336; color: white; border: none; border-radius: 3px; cursor: pointer; font-size: 12px; display: none;">×</button>
                    </div>
                `;
                loadTables();
                setTimeout(() => {
                    resultsEl.innerHTML = "";
                }, 3000);
            } else {
                resultsEl.innerHTML = `<div style="padding: 8px; background: #f8d7da; border: 1px solid #f5c6cb; border-radius: 3px; font-size: 14px;">❌ ${result.error}</div>`;
            }
        } catch (err) {
            resultsEl.innerHTML = `<div style="padding: 8px; background: #f8d7da; border: 1px solid #f5c6cb; border-radius: 3px; font-size: 14px;">❌ ${err.message}</div>`;
        }
    }

    async function loadTables() {
        const listEl = document.getElementById("tablesList");
        if (!listEl) return;

        try {
            listEl.innerHTML = "Loading...";
            const response = await fetch(`/api/datasources/${selectedDataSource.name}/sqlite/tables`);
            const result = await response.json();

            if (result.success && result.rows && result.rows.length > 0) {
                listEl.innerHTML = result.rows
                    .map(
                        (row) => `
                    <div class="table-item" data-name="${row.name}" style="padding: 8px; border: 1px solid #2196f3; margin-bottom: 4px; border-radius: 3px; cursor: pointer; background: white; transition: background 0.2s;" onmouseover="this.style.background='#e3f2fd'" onmouseout="this.style.background='white'">
                        📋 ${row.name}
                    </div>
                `
                    )
                    .join("");

                document.querySelectorAll(".table-item").forEach((item) => {
                    item.addEventListener("click", () => selectTable(item.dataset.name));
                });
            } else {
                listEl.innerHTML =
                    '<p style="color: #999; font-size: 13px; text-align: center; padding: 20px;">No tables found. Create one above.</p>';
            }
        } catch (err) {
            listEl.innerHTML = `<div style="padding: 8px; background: #f8d7da; border: 1px solid #f5c6cb; border-radius: 3px; font-size: 13px;">❌ ${err.message}</div>`;
        }
    }

    async function selectTable(tableName) {
        currentTable = tableName;
        currentOffset = 0;

        document.getElementById("selectedTableName").textContent = tableName;
        document.getElementById("tableDetails").style.display = "block";

        // Load schema
        await loadTableSchema(tableName);

        // Load data
        await loadTableData(tableName);
    }

    async function loadTableSchema(tableName) {
        const schemaEl = document.getElementById("tableSchema");
        if (!schemaEl) return;

        try {
            const response = await fetch(
                `/api/datasources/${selectedDataSource.name}/sqlite/tables/${tableName}/schema`
            );
            const result = await response.json();

            if (result.success && result.rows) {
                const schemaHtml = `
                    <table style="width: 100%; border-collapse: collapse;">
                        <thead>
                            <tr style="background: #f5f5f5;">
                                <th style="padding: 4px; text-align: left; border-bottom: 2px solid #ddd;">Column</th>
                                <th style="padding: 4px; text-align: left; border-bottom: 2px solid #ddd;">Type</th>
                                <th style="padding: 4px; text-align: left; border-bottom: 2px solid #ddd;">Not Null</th>
                                <th style="padding: 4px; text-align: left; border-bottom: 2px solid #ddd;">Default</th>
                                <th style="padding: 4px; text-align: left; border-bottom: 2px solid #ddd;">PK</th>
                            </tr>
                        </thead>
                        <tbody>
                            ${result.rows
                                .map(
                                    (col) => `
                                <tr>
                                    <td style="padding: 4px; border-bottom: 1px solid #eee;"><strong>${col.name}</strong></td>
                                    <td style="padding: 4px; border-bottom: 1px solid #eee;">${col.type}</td>
                                    <td style="padding: 4px; border-bottom: 1px solid #eee;">${col.notnull ? "✓" : ""}</td>
                                    <td style="padding: 4px; border-bottom: 1px solid #eee;">${col.dflt_value || ""}</td>
                                    <td style="padding: 4px; border-bottom: 1px solid #eee;">${col.pk ? "✓" : ""}</td>
                                </tr>
                            `
                                )
                                .join("")}
                        </tbody>
                    </table>
                `;
                schemaEl.innerHTML = schemaHtml;
            }
        } catch (err) {
            schemaEl.innerHTML = `<div style="color: #f44336;">Error: ${err.message}</div>`;
        }
    }

    async function loadTableData(tableName, offset = 0) {
        const dataEl = document.getElementById("tableData");
        const paginationEl = document.getElementById("dataPagination");
        if (!dataEl) return;

        try {
            dataEl.innerHTML = "Loading...";
            const response = await fetch(
                `/api/datasources/${selectedDataSource.name}/sqlite/tables/${tableName}/data?limit=${PAGE_SIZE}&offset=${offset}`
            );
            const result = await response.json();

            if (result.success && result.rows && result.rows.length > 0) {
                const columns = Object.keys(result.rows[0]);
                const tableHtml = `
                    <table style="width: 100%; border-collapse: collapse; font-size: 13px;">
                        <thead>
                            <tr style="background: #f5f5f5;">
                                ${columns.map((col) => `<th style="padding: 6px; text-align: left; border-bottom: 2px solid #ddd; white-space: nowrap;">${col}</th>`).join("")}
                                <th style="padding: 6px; text-align: center; border-bottom: 2px solid #ddd;">Actions</th>
                            </tr>
                        </thead>
                        <tbody>
                            ${result.rows
                                .map(
                                    (row, idx) => `
                                <tr style="border-bottom: 1px solid #eee;" data-row-index="${idx}">
                                    ${columns.map((col) => `<td style="padding: 6px; max-width: 200px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap;" title="${row[col]}">${row[col]}</td>`).join("")}
                                    <td style="padding: 6px; text-align: center;">
                                        <button class="edit-row" data-row='${JSON.stringify(row).replace(/'/g, "&apos;")}' style="padding: 2px 6px; background: #2196f3; color: white; border: none; border-radius: 2px; cursor: pointer; font-size: 11px; margin-right: 4px;">Edit</button>
                                        <button class="delete-row" data-row-id="${row[columns[0]]}" style="padding: 2px 6px; background: #f44336; color: white; border: none; border-radius: 2px; cursor: pointer; font-size: 11px;">Delete</button>
                                    </td>
                                </tr>
                            `
                                )
                                .join("")}
                        </tbody>
                    </table>
                `;
                dataEl.innerHTML = tableHtml;

                // Add event listeners
                document.querySelectorAll(".edit-row").forEach((btn) => {
                    btn.addEventListener("click", () => editRow(JSON.parse(btn.dataset.row.replace(/&apos;/g, "'"))));
                });

                document.querySelectorAll(".delete-row").forEach((btn) => {
                    btn.addEventListener("click", () => deleteRow(btn.dataset.rowId));
                });

                // Pagination
                const totalPages = Math.ceil(result.totalCount / PAGE_SIZE);
                const currentPage = Math.floor(offset / PAGE_SIZE) + 1;
                paginationEl.innerHTML = `
                    <div>Showing ${offset + 1}-${Math.min(offset + PAGE_SIZE, result.totalCount)} of ${result.totalCount} rows</div>
                    <div style="display: flex; gap: 8px;">
                        <button ${currentPage === 1 ? "disabled" : ""} onclick="loadTableData('${tableName}', ${offset - PAGE_SIZE})" style="padding: 4px 8px; border: 1px solid #ccc; border-radius: 3px; cursor: pointer; background: white;">Previous</button>
                        <span style="padding: 4px 8px;">Page ${currentPage} of ${totalPages}</span>
                        <button ${currentPage === totalPages ? "disabled" : ""} onclick="loadTableData('${tableName}', ${offset + PAGE_SIZE})" style="padding: 4px 8px; border: 1px solid #ccc; border-radius: 3px; cursor: pointer; background: white;">Next</button>
                    </div>
                `;
                currentOffset = offset;
            } else {
                dataEl.innerHTML = '<p style="color: #999; text-align: center; padding: 20px;">No data found</p>';
                paginationEl.innerHTML = "";
            }
        } catch (err) {
            dataEl.innerHTML = `<div style="color: #f44336; padding: 8px;">Error: ${err.message}</div>`;
        }
    }

    // Make loadTableData globally accessible for pagination buttons
    window.loadTableData = loadTableData;

    async function addColumnToTable() {
        const colName = document.getElementById("addColName").value.trim();
        const colType = document.getElementById("addColType").value;
        const colDefault = document.getElementById("addColDefault").value.trim();
        const colNotNull = document.getElementById("addColNotNull").checked;
        const resultsEl = document.getElementById("addColumnResults");

        if (!colName) {
            resultsEl.innerHTML =
                '<div style="padding: 6px; background: #fff3cd; border: 1px solid #ffc107; border-radius: 3px; font-size: 13px;">⚠️ Please enter column name</div>';
            return;
        }

        try {
            const column = {
                name: colName,
                type: colType,
                notNull: colNotNull,
                default: colDefault || undefined
            };

            const response = await fetch(`/api/datasources/${selectedDataSource.name}/sqlite/add-column`, {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({ table: currentTable, column })
            });
            const result = await response.json();

            if (result.success) {
                resultsEl.innerHTML =
                    '<div style="padding: 6px; background: #d4edda; border: 1px solid #c3e6cb; border-radius: 3px; font-size: 13px;">✅ Column added</div>';
                document.getElementById("addColName").value = "";
                document.getElementById("addColDefault").value = "";
                document.getElementById("addColNotNull").checked = false;
                await loadTableSchema(currentTable);
                await loadTableData(currentTable);
                setTimeout(() => {
                    resultsEl.innerHTML = "";
                }, 3000);
            } else {
                resultsEl.innerHTML = `<div style="padding: 6px; background: #f8d7da; border: 1px solid #f5c6cb; border-radius: 3px; font-size: 13px;">❌ ${result.error}</div>`;
            }
        } catch (err) {
            resultsEl.innerHTML = `<div style="padding: 6px; background: #f8d7da; border: 1px solid #f5c6cb; border-radius: 3px; font-size: 13px;">❌ ${err.message}</div>`;
        }
    }

    function showAddRowForm() {
        // Get schema first
        fetch(`/api/datasources/${selectedDataSource.name}/sqlite/tables/${currentTable}/schema`)
            .then((res) => res.json())
            .then((result) => {
                if (result.success && result.rows) {
                    const columns = result.rows;
                    const formHtml = `
                        <div style="position: fixed; top: 0; left: 0; right: 0; bottom: 0; background: rgba(0,0,0,0.5); display: flex; align-items: center; justify-content: center; z-index: 9999;" id="addRowModal">
                            <div style="background: white; padding: 20px; border-radius: 8px; max-width: 500px; width: 90%; max-height: 80vh; overflow: auto;">
                                <h4 style="margin: 0 0 16px 0;">Add Row to ${currentTable}</h4>
                                <div id="addRowForm">
                                    ${columns
                                        .filter((col) => !col.pk)
                                        .map(
                                            (col) => `
                                        <div style="margin-bottom: 12px;">
                                            <label style="display: block; font-size: 13px; margin-bottom: 4px; font-weight: bold;">${col.name} ${col.notnull ? "*" : ""}</label>
                                            <input type="text" data-column="${col.name}" data-type="${col.type}" placeholder="${col.dflt_value || ""}" style="width: 100%; padding: 8px; border: 1px solid #ccc; border-radius: 3px;" />
                                            <div style="font-size: 11px; color: #666;">Type: ${col.type}</div>
                                        </div>
                                    `
                                        )
                                        .join("")}
                                </div>
                                <div style="display: flex; gap: 8px; justify-content: flex-end; margin-top: 16px;">
                                    <button onclick="document.getElementById('addRowModal').remove()" style="padding: 8px 16px; background: #6c757d; color: white; border: none; border-radius: 3px; cursor: pointer;">Cancel</button>
                                    <button id="submitAddRow" style="padding: 8px 16px; background: #4caf50; color: white; border: none; border-radius: 3px; cursor: pointer;">Add Row</button>
                                </div>
                                <div id="addRowModalResults" style="margin-top: 8px;"></div>
                            </div>
                        </div>
                    `;
                    document.body.insertAdjacentHTML("beforeend", formHtml);

                    document.getElementById("submitAddRow").addEventListener("click", async () => {
                        const inputs = document.querySelectorAll("#addRowForm input");
                        const data = {};
                        inputs.forEach((input) => {
                            if (input.value) {
                                data[input.dataset.column] = input.value;
                            }
                        });

                        try {
                            const response = await fetch(
                                `/api/datasources/${selectedDataSource.name}/sqlite/tables/${currentTable}/rows`,
                                {
                                    method: "POST",
                                    headers: { "Content-Type": "application/json" },
                                    body: JSON.stringify({ data })
                                }
                            );
                            const result = await response.json();

                            if (result.success) {
                                document.getElementById("addRowModal").remove();
                                await loadTableData(currentTable, currentOffset);
                            } else {
                                document.getElementById("addRowModalResults").innerHTML =
                                    `<div style="padding: 6px; background: #f8d7da; border: 1px solid #f5c6cb; border-radius: 3px; font-size: 13px;">❌ ${result.error}</div>`;
                            }
                        } catch (err) {
                            document.getElementById("addRowModalResults").innerHTML =
                                `<div style="padding: 6px; background: #f8d7da; border: 1px solid #f5c6cb; border-radius: 3px; font-size: 13px;">❌ ${err.message}</div>`;
                        }
                    });
                }
            });
    }

    function editRow(rowData) {
        // Get schema first
        fetch(`/api/datasources/${selectedDataSource.name}/sqlite/tables/${currentTable}/schema`)
            .then((res) => res.json())
            .then((result) => {
                if (result.success && result.rows) {
                    const columns = result.rows;
                    const pkColumn = columns.find((col) => col.pk);
                    const formHtml = `
                        <div style="position: fixed; top: 0; left: 0; right: 0; bottom: 0; background: rgba(0,0,0,0.5); display: flex; align-items: center; justify-content: center; z-index: 9999;" id="editRowModal">
                            <div style="background: white; padding: 20px; border-radius: 8px; max-width: 500px; width: 90%; max-height: 80vh; overflow: auto;">
                                <h4 style="margin: 0 0 16px 0;">Edit Row</h4>
                                <div id="editRowForm">
                                    ${columns
                                        .map(
                                            (col) => `
                                        <div style="margin-bottom: 12px;">
                                            <label style="display: block; font-size: 13px; margin-bottom: 4px; font-weight: bold;">${col.name} ${col.pk ? "(PK)" : ""}</label>
                                            <input type="text" data-column="${col.name}" value="${rowData[col.name] || ""}" ${col.pk ? "disabled" : ""} style="width: 100%; padding: 8px; border: 1px solid #ccc; border-radius: 3px; ${col.pk ? "background: #f5f5f5;" : ""}" />
                                        </div>
                                    `
                                        )
                                        .join("")}
                                </div>
                                <div style="display: flex; gap: 8px; justify-content: flex-end; margin-top: 16px;">
                                    <button onclick="document.getElementById('editRowModal').remove()" style="padding: 8px 16px; background: #6c757d; color: white; border: none; border-radius: 3px; cursor: pointer;">Cancel</button>
                                    <button id="submitEditRow" style="padding: 8px 16px; background: #2196f3; color: white; border: none; border-radius: 3px; cursor: pointer;">Update</button>
                                </div>
                                <div id="editRowModalResults" style="margin-top: 8px;"></div>
                            </div>
                        </div>
                    `;
                    document.body.insertAdjacentHTML("beforeend", formHtml);

                    document.getElementById("submitEditRow").addEventListener("click", async () => {
                        const inputs = document.querySelectorAll("#editRowForm input:not([disabled])");
                        const data = {};
                        inputs.forEach((input) => {
                            data[input.dataset.column] = input.value;
                        });

                        const rowId = rowData[pkColumn.name];

                        try {
                            const response = await fetch(
                                `/api/datasources/${selectedDataSource.name}/sqlite/tables/${currentTable}/rows/${rowId}`,
                                {
                                    method: "PUT",
                                    headers: { "Content-Type": "application/json" },
                                    body: JSON.stringify({ data, idColumn: pkColumn.name })
                                }
                            );
                            const result = await response.json();

                            if (result.success) {
                                document.getElementById("editRowModal").remove();
                                await loadTableData(currentTable, currentOffset);
                            } else {
                                document.getElementById("editRowModalResults").innerHTML =
                                    `<div style="padding: 6px; background: #f8d7da; border: 1px solid #f5c6cb; border-radius: 3px; font-size: 13px;">❌ ${result.error}</div>`;
                            }
                        } catch (err) {
                            document.getElementById("editRowModalResults").innerHTML =
                                `<div style="padding: 6px; background: #f8d7da; border: 1px solid #f5c6cb; border-radius: 3px; font-size: 13px;">❌ ${err.message}</div>`;
                        }
                    });
                }
            });
    }

    async function deleteRow(rowId) {
        if (!confirm("Delete this row?")) return;

        // Get schema to find PK column
        const schemaRes = await fetch(
            `/api/datasources/${selectedDataSource.name}/sqlite/tables/${currentTable}/schema`
        );
        const schemaResult = await schemaRes.json();
        const pkColumn = schemaResult.rows.find((col) => col.pk);

        try {
            const response = await fetch(
                `/api/datasources/${selectedDataSource.name}/sqlite/tables/${currentTable}/rows/${rowId}?idColumn=${pkColumn.name}`,
                {
                    method: "DELETE"
                }
            );
            const result = await response.json();

            if (result.success) {
                await loadTableData(currentTable, currentOffset);
            } else {
                alert(`Delete failed: ${result.error}`);
            }
        } catch (err) {
            alert(`Delete failed: ${err.message}`);
        }
    }

    async function deleteDataSource(name) {
        try {
            const response = await fetch(`/api/datasources/${name}`, { method: "DELETE" });
            const result = await response.json();
            if (result.success) {
                await loadDataSources();
                selectedDataSource = null;
                renderDataSourceEditor();
                saveState();
            } else {
                alert(`Delete failed: ${result.error || "Unknown error"}`);
            }
        } catch (err) {
            alert(`Delete failed: ${err.message}`);
        }
    }

    async function runTestQuery() {
        const query = document.getElementById("testQuery").value.trim();
        // Allow empty queries for JSON sources (returns all data)
        if (query === undefined || query === null) {
            alert("Please enter a query");
            return;
        }

        try {
            const response = await fetch(`/api/datasources/${selectedDataSource.name}/query`, {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({ query })
            });
            const result = await response.json();

            const resultsEl = document.getElementById("queryResults");
            if (result.success) {
                resultsEl.innerHTML = `
                    <div style="padding: 8px; background: #d4edda; border: 1px solid #c3e6cb; border-radius: 3px; margin-bottom: 8px;">
                        ✅ Query successful: ${result.count} rows returned
                    </div>
                    <div style="max-height: 300px; overflow: auto; border: 1px solid #ccc; border-radius: 3px; padding: 8px;">
                        <pre style="margin: 0; font-size: 12px;">${JSON.stringify(result.rows, null, 2)}</pre>
                    </div>
                `;
            } else {
                resultsEl.innerHTML = `
                    <div style="padding: 8px; background: #f8d7da; border: 1px solid #f5c6cb; border-radius: 3px;">
                        ❌ Query failed: ${result.error || "Unknown error"}
                    </div>
                `;
            }
        } catch (err) {
            const resultsEl = document.getElementById("queryResults");
            resultsEl.innerHTML = `
                <div style="padding: 8px; background: #f8d7da; border: 1px solid #f5c6cb; border-radius: 3px;">
                    ❌ Error: ${err.message}
                </div>
            `;
        }
    }

    // Add Data Source button handler
    const addDataSourceBtn = document.getElementById("addDataSource");
    if (addDataSourceBtn) {
        addDataSourceBtn.addEventListener("click", () => {
            showDataSourceModal();
        });
    }

    // Data Source Modal Management
    function showDataSourceModal() {
        const modal = document.getElementById("dataSourceModal");
        const form = document.getElementById("dataSourceForm");

        // Reset form
        form.reset();
        document.getElementById("sqliteOptions").style.display = "none";
        updatePathHelp();

        // Show modal
        modal.classList.add("active");
    }

    function hideDataSourceModal() {
        const modal = document.getElementById("dataSourceModal");
        modal.classList.remove("active");
    }

    // Type selector change handler
    const dsTypeSelect = document.getElementById("dsType");
    if (dsTypeSelect) {
        dsTypeSelect.addEventListener("change", (e) => {
            const sqliteOptions = document.getElementById("sqliteOptions");
            if (e.target.value === "sqlite") {
                sqliteOptions.style.display = "block";
            } else {
                sqliteOptions.style.display = "none";
            }
            updatePathHelp();
        });
    }

    // Database mode change handler
    const dbModeRadios = document.querySelectorAll('input[name="dbMode"]');
    dbModeRadios.forEach((radio) => {
        radio.addEventListener("change", updatePathHelp);
    });

    function updatePathHelp() {
        const type = document.getElementById("dsType").value;
        const mode = document.querySelector('input[name="dbMode"]:checked')?.value;
        const pathHelp = document.getElementById("pathHelp");
        const pathInput = document.getElementById("dsPath");

        if (type === "sqlite") {
            if (mode === "create") {
                pathHelp.textContent = "Path where new database will be created (e.g., ./data/mynew.db)";
                pathInput.placeholder = "e.g., ./data/mynew.db";
            } else {
                pathHelp.textContent = "Path to existing database file";
                pathInput.placeholder = "e.g., ./data/existing.db";
            }
        } else if (type === "json") {
            pathHelp.textContent = "Path to existing JSON file";
            pathInput.placeholder = "e.g., ./data/data.json";
        } else {
            pathHelp.textContent = "Relative or absolute file path";
            pathInput.placeholder = "e.g., ./data/file";
        }
    }

    // Browse button handler
    const browseBtn = document.getElementById("browseFile");
    const fileInput = document.getElementById("fileInput");
    if (browseBtn && fileInput) {
        browseBtn.addEventListener("click", () => {
            const type = document.getElementById("dsType").value;
            if (type === "sqlite") {
                fileInput.accept = ".db,.sqlite,.sqlite3";
            } else if (type === "json") {
                fileInput.accept = ".json";
            }
            fileInput.click();
        });

        fileInput.addEventListener("change", (e) => {
            if (e.target.files.length > 0) {
                const file = e.target.files[0];
                document.getElementById("dsPath").value = file.path || file.name;
            }
        });
    }

    // Cancel button handler
    const cancelBtn = document.getElementById("cancelDataSource");
    if (cancelBtn) {
        cancelBtn.addEventListener("click", hideDataSourceModal);
    }

    // Form submit handler
    const dataSourceForm = document.getElementById("dataSourceForm");
    if (dataSourceForm) {
        dataSourceForm.addEventListener("submit", async (e) => {
            e.preventDefault();

            const name = document.getElementById("dsName").value.trim();
            const type = document.getElementById("dsType").value;
            const path = document.getElementById("dsPath").value.trim();
            const mode = type === "sqlite" ? document.querySelector('input[name="dbMode"]:checked')?.value : "link";

            if (!name || !type || !path) {
                alert("Please fill in all required fields");
                return;
            }

            await createDataSource(name, type, path, mode);
            hideDataSourceModal();
        });
    }

    async function createDataSource(name, type, path, mode = "link") {
        try {
            const config = {
                path,
                createNew: type === "sqlite" && mode === "create"
            };

            const response = await fetch("/api/datasources", {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({ name, type, config })
            });
            const result = await response.json();
            if (result.success) {
                await loadDataSources();
                selectDataSource(name);
            } else {
                alert(`Failed to create data source: ${result.error || "Unknown error"}`);
            }
        } catch (err) {
            alert(`Failed to create data source: ${err.message}`);
        }
    }

    // ===== Tab Management =====
    // Setup tab switching - must be after loadDataSources is defined
    const tabs = document.querySelectorAll(".tab");
    const tabContents = document.querySelectorAll(".tab-content");

    console.log("[Tab Setup] Found tabs:", tabs.length);
    console.log("[Tab Setup] Found tab contents:", tabContents.length);

    tabs.forEach((tab) => {
        tab.addEventListener("click", () => {
            const targetTab = tab.dataset.tab;
            console.log("[Tab Click] Switching to tab:", targetTab);

            // Update active tab
            tabs.forEach((t) => {
                t.classList.remove("active");
                console.log("[Tab Click] Removed active from tab:", t.dataset.tab);
            });
            tab.classList.add("active");
            console.log("[Tab Click] Added active to tab:", targetTab);

            // Update active content
            tabContents.forEach((content) => {
                content.classList.remove("active");
                console.log("[Tab Click] Removed active from content:", content.id);
            });
            const targetContent = document.getElementById(`${targetTab}-tab`);
            console.log("[Tab Click] Target content element:", targetContent ? targetContent.id : "NOT FOUND");
            if (targetContent) {
                targetContent.classList.add("active");
                console.log("[Tab Click] Added active to content:", targetContent.id);
                console.log("[Tab Click] Content display style:", window.getComputedStyle(targetContent).display);
            }

            // Load data sources when switching to that tab
            if (targetTab === "datasources") {
                loadDataSources();
            }

            // Save state
            saveState();
        });
    });
})();
