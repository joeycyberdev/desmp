(() => {
  const reduced = matchMedia("(prefers-reduced-motion: reduce)");
  const conversations = {
    survival: [
      [
        ["mijnwerker", "Ik haal steen. Heb jij hout?"],
        ["verkenner", "Genoeg voor een werkbank!"],
      ],
      [
        ["verkenner", "Wie heeft mijn bessen gepakt?"],
        ["vos", "Snuf!"],
      ],
      [
        ["mijnwerker", "Ik hoor water onder ons."],
        ["verkenner", "Wacht, ik pak een fakkel."],
      ],
      [
        ["verkenner", "Zullen we hier bouwen?"],
        ["mijnwerker", "Ja, met uitzicht op de rivier."],
      ],
    ],
    lifesteal: [
      [
        ["lifesteal-red", "Revanche?"],
        ["lifesteal-violet", "Kom maar op!"],
      ],
      [
        ["lifesteal-violet", "Nog één hart…"],
        ["lifesteal-red", "Ik zag het!"],
      ],
      [
        ["lifesteal-red", "Hé, mijn hart!"],
        ["lifesteal-violet", "Kom het halen."],
      ],
      [
        ["lifesteal-violet", "Links of rechts?"],
        ["lifesteal-red", "Bijna ingetrapt!"],
      ],
    ],
    events: [
      [["events-runner", "Die rij is straks weg!"]],
      [["events-runner", "Kijk, één blok over!"]],
      [["events-runner", "Niet achterom kijken…"]],
      [["events-runner", "Hup! Net gehaald."]],
    ],
  };
  const onClick = {
    mijnwerker: ["Nog één blok!", "Deze steen is zo los."],
    verkenner: ["Hé, daar ben je!", "Kom je mee naar de rivier?"],
    vos: ["Snuf, snuf!", "Mrrp?"],
    "lifesteal-red": ["Nog een ronde?", "Deze is voor mij!"],
    "lifesteal-violet": ["Ik ben er klaar voor.", "Raak me dan!"],
    "events-runner": ["Drie, twee… spring!", "Daar gaan we!"],
  };
  function attachDialogue(hero) {
    const bubble = hero.querySelector(".scene-dialogue");
    const pause = hero.querySelector(".scene-pause");
    if (!bubble) return;
    const last = new Map();
    let lastWorld = "";
    let wasEnabled = false;
    let onScreen = !("IntersectionObserver" in window);
    let timer;
    let stopFollowing;
    let speaker;
    let lineWidth = 0;
    let lineHeight = 0;
    let layout;

    function pick(list, key) {
      const prior = last.get(key);
      const options = list.filter((entry) => entry !== prior);
      const choice =
        options[Math.floor(Math.random() * options.length)] ?? list[0];
      last.set(key, choice);
      return choice;
    }
    const world = () => hero.dataset.worldActive || "survival";
    function loaded() {
      return world() === "survival"
        ? hero.dataset.castReady === "true"
        : hero.dataset[world() + "Ready"] === "true";
    }
    function allowed(explicit = false) {
      return (
        loaded() &&
        onScreen &&
        !document.hidden &&
        hero.dataset.motionPaused !== "true" &&
        (explicit || !reduced.matches)
      );
    }
    function clearLine() {
      clearTimeout(timer);
      stopFollowing?.();
      stopFollowing = null;
      bubble.hidden = true;
      speaker = null;
    }
    function queue(callback, delay) {
      clearTimeout(timer);
      timer = setTimeout(callback, delay);
    }
    function nextExchange(delay = 7500 + Math.random() * 6500) {
      if (!allowed()) return;
      queue(() => {
        if (allowed()) showLine(pick(conversations[world()], world()), 0);
      }, delay);
    }
    const activeStage = () => hero.querySelector(
      world() === "survival" ? ".cast-stage" : '.mode-stage[data-stage="' + world() + '"]',
    );
    function measure() {
      const stage = activeStage();
      if (!stage) return false;
      const bounds = stage.getBoundingClientRect();
      if (!bounds.width || !bounds.height) return false;
      const region = hero.getBoundingClientRect();
      const originX = region.left + hero.clientLeft;
      const originY = region.top + hero.clientTop;
      const x = bounds.left - originX, y = bounds.top - originY;
      const margin = 11;
      layout = {
        stage, x, y, width: bounds.width, height: bounds.height, border: bubble.clientTop,
        left: Math.max(margin, x + margin),
        right: Math.min(hero.clientWidth - margin, x + bounds.width - margin),
        top: Math.max(margin, y + margin),
        bottom: Math.min(hero.clientHeight - margin, y + bounds.height - margin),
      };
      if (world() === "survival" && matchMedia("(max-width: 680px) and (orientation: portrait)").matches) {
        const signature = hero.querySelector(".hero-signature")?.getBoundingClientRect();
        if (signature) layout.top = Math.max(layout.top, signature.bottom - originY + 6);
      }
      // The runner faces the open right side of the frame throughout each jump.
      // Reserve that space for the whole line, including on narrow phone screens.
      bubble.style.maxWidth = world() === "events"
        ? Math.min(242, bounds.width * 0.40 - margin) + "px" : "";
      const rect = bubble.getBoundingClientRect();
      lineWidth = rect.width;
      lineHeight = rect.height;
      return true;
    }
    function speakerAnchor(actor) {
      if (!layout) return null;
      let xy;
      if (world() === "survival") {
        const target = layout.stage.querySelector('[data-character="' + actor + '"]');
        if (!target || !target.style.left || !target.style.top) return null;
        xy = {
          x: parseFloat(target.style.left) / 100,
          y: parseFloat(target.style.top) / 100,
        };
      } else {
        xy = window.DeSMPModeStage?.anchor(actor, hero);
        if (!xy) return null;
      }
      return {
        x: layout.x + xy.x * layout.width,
        y: layout.y + xy.y * layout.height,
      };
    }
    const clamp = (v, low, high) => Math.max(low, Math.min(high, v));
    function place() {
      if (world() === "lifesteal") {
        // Each fighter speaks from the same arena corner for the whole exchange.
        const red = speaker === "lifesteal-red";
        const mark = layout.x + layout.width * (red ? 0.30 : 0.70);
        const x = clamp(mark - (red ? lineWidth - 18 : 18), layout.left, layout.right - lineWidth);
        const y = layout.top;
        bubble.dataset.side = "above";
        bubble.style.setProperty("--tip", clamp(mark - x - bubble.clientLeft, 11, lineWidth - 13) + "px");
        bubble.style.transform = "translate3d(" + x + "px," + y + "px,0)";
        return true;
      }
      const point = speakerAnchor(speaker);
      if (!point) return false;
      if (speaker === "events-runner") {
        const gap = clamp(layout.height * 0.042, 12, 24);
        const x = clamp(point.x + gap, layout.left, layout.right - lineWidth);
        const y = clamp(point.y - lineHeight * 0.57, layout.top, layout.bottom - lineHeight);
        bubble.dataset.side = "right";
        bubble.style.setProperty("--tip-y", clamp(point.y - y - layout.border, 9, lineHeight - 9) + "px");
        bubble.style.transform = "translate3d(" + x + "px," + y + "px,0)";
        return true;
      }
      const radius = clamp(layout.height * 0.105, 22, 56);
      const centerX =
        point.x - lineWidth * (speaker === "mijnwerker" ? 0.65 : 0.5);
      const centerY = point.y - lineHeight / 2;
      const candidates = [
        ["above", centerX, point.y - radius - lineHeight - 8],
        ["left", point.x - radius - lineWidth - 6, centerY],
        ["right", point.x + radius + 6, centerY],
        ["below", centerX, point.y + radius + 8],
      ];
      const faces = [
        point,
        ...["mijnwerker", "verkenner", "vos"]
          .filter((id) => id !== speaker)
          .map(speakerAnchor)
          .filter(Boolean),
      ];
      // Leave the other villagers and the fox visible when the cast moves.
      let lowestCost = Infinity;
      let best;
      for (const [side, idealX, idealY] of candidates) {
        const x = clamp(idealX, layout.left, layout.right - lineWidth);
        const y = clamp(
          idealY,
          layout.top,
          Math.max(layout.top, layout.bottom - lineHeight),
        );
        let cost =
          Math.abs(x - idealX) +
          Math.abs(y - idealY) +
          (side === "above" ? 0 : 12);
        if (side === "below") cost += 28;
        for (const face of faces) {
          const w = Math.max(
            0,
            Math.min(x + lineWidth, face.x + radius) -
              Math.max(x, face.x - radius),
          );
          const h = Math.max(
            0,
            Math.min(y + lineHeight, face.y + radius) -
              Math.max(y, face.y - radius),
          );
          cost += w * h;
        }
        if (cost < lowestCost) {
          lowestCost = cost;
          best = { x, y, side };
        }
      }
      const { x, y, side } = best;
      bubble.dataset.side = side;
      bubble.style.setProperty(
        "--tip",
        clamp(point.x - x, 12, lineWidth - 12) + "px",
      );
      bubble.style.transform = "translate3d(" + x + "px," + y + "px,0)";
      return true;
    }
    function showLine(exchange, index, explicit = false) {
      clearLine();
      if (!allowed(explicit)) return;
      const [actor, text] = exchange[index];
      speaker = actor;
      bubble.textContent = text;
      bubble.dataset.speaker = actor;
      bubble.hidden = false;
      if (!measure() || !place()) {
        clearLine();
        nextExchange(800);
        return;
      }
      if (world() === "survival") {
        const observer = new MutationObserver(place);
        observer.observe(layout.stage, {
          subtree: true, attributes: true, attributeFilter: ["style"],
        });
        stopFollowing = () => observer.disconnect();
      } else if (world() === "events") {
        stopFollowing = window.DeSMPModeStage?.onPose(hero, place);
      }
      queue(
        () => {
          clearLine();
          if (exchange[index + 1])
            queue(() => showLine(exchange, index + 1, explicit), 400);
          else nextExchange();
        },
        2150 + text.length * 37,
      );
    }
    function respond(actor) {
      if (!onClick[actor] || !allowed(true)) return;
      showLine([[actor, pick(onClick[actor], actor)]], 0, true);
    }
    function sync() {
      if (pause) pause.hidden = !loaded() || reduced.matches;
      const enabled = allowed();
      if (speaker && !allowed(true)) clearLine();
      if (enabled === wasEnabled && lastWorld === world()) return;
      clearLine();
      lastWorld = world();
      wasEnabled = enabled;
      if (enabled) nextExchange(1300 + Math.random() * 1150);
    }
    pause?.addEventListener("click", () => {
      const paused = hero.dataset.motionPaused !== "true";
      hero.dataset.motionPaused = String(paused);
      pause.dataset.paused = String(paused);
      pause.title = paused ? "Scène afspelen" : "Scène pauzeren";
      pause.setAttribute("aria-label", pause.title);
      sync();
    });
    hero.addEventListener("desmp:worldchange", sync);
    hero.addEventListener("desmp:speak", (event) =>
      respond(event.detail?.speaker),
    );
    const cast = hero.querySelector(".cast-stage");
    if (cast)
      new MutationObserver(() => {
        if (cast.dataset.action) respond(cast.dataset.action);
      }).observe(cast, { attributes: true, attributeFilter: ["data-action"] });
    new MutationObserver(sync).observe(hero, {
      attributes: true,
      attributeFilter: [
        "data-cast-ready",
        "data-lifesteal-ready",
        "data-events-ready",
        "data-world-active",
        "data-motion-paused",
      ],
    });
    document.addEventListener("visibilitychange", sync);
    const resize = () => {
      if (speaker && measure()) place();
    };
    if ("ResizeObserver" in window) {
      const observer = new ResizeObserver(resize);
      observer.observe(hero);
      observer.observe(bubble);
      const stage = activeStage();
      if (stage) observer.observe(stage);
    } else window.addEventListener("resize", resize);
    reduced.addEventListener("change", () => {
      if (reduced.matches && hero.dataset.motionPaused === "true")
        pause?.click();
      sync();
    });
    if ("IntersectionObserver" in window)
      new IntersectionObserver(([entry]) => {
        onScreen = entry.isIntersecting;
        sync();
      }).observe(activeStage() || hero);
    sync();
  }
  document.querySelectorAll(".play-hero").forEach(attachDialogue);
})();
