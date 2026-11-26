(() => {
  const menu = document.querySelector(".menu-toggle");
  const navigation = document.querySelector("#navigatie");
  const mobile = matchMedia("(max-width: 760px)");
  function setMenu(open) {
    navigation.classList.toggle("open", open);
    menu.setAttribute("aria-expanded", String(open));
    menu.setAttribute("aria-label", open ? "Menu sluiten" : "Menu openen");
  }
  menu.hidden = false;
  document.documentElement.classList.add("enhanced");
  menu.addEventListener("click", () =>
    setMenu(menu.getAttribute("aria-expanded") !== "true"),
  );
  navigation.addEventListener("click", (event) => {
    if (event.target.closest("a")) setMenu(false);
  });
  document.addEventListener("keydown", (event) => {
    if (event.key === "Escape" && navigation.classList.contains("open")) {
      setMenu(false);
      menu.focus();
    }
  });
  document.addEventListener("click", (event) => {
    if (!event.target.closest(".site-header")) setMenu(false);
  });
  mobile.addEventListener("change", () => setMenu(false));

  const toast = document.querySelector(".toast");
  let toastTimer;
  function announce(message) {
    clearTimeout(toastTimer);
    toast.textContent = message;
    toast.classList.add("show");
    toastTimer = setTimeout(() => {
      toast.classList.remove("show");
      toast.textContent = "";
    }, 2600);
  }
  function fallbackCopy(button, value) {
    const input = document.createElement("textarea");
    input.value = value;
    input.setAttribute("readonly", "");
    input.style.cssText = "position:fixed;left:-10000px;top:0";
    document.body.append(input);
    input.select();
    let copied = false;
    try {
      copied = document.execCommand("copy");
    } catch {}
    input.remove();
    button.focus({ preventScroll: true });
    if (!copied) {
      const selection = getSelection();
      const range = document.createRange();
      range.selectNodeContents(button.querySelector("span"));
      selection.removeAllRanges();
      selection.addRange(range);
    }
    return copied;
  }
  document.querySelectorAll("[data-copy]").forEach((button) => {
    button.addEventListener("click", async () => {
      const value = button.dataset.copy;
      let copied;
      try {
        await navigator.clipboard.writeText(value);
        copied = true;
      } catch {
        copied = fallbackCopy(button, value);
      }
      announce(
        copied
          ? value + " gekopieerd"
          : "Tekst geselecteerd. Kopieer de selectie.",
      );
    });
  });

  const tablist = document.querySelector(".edition-nav");
  if (tablist) {
    const tabs = Array.from(tablist.querySelectorAll("a"));
    const bookPage = tablist.closest(".book-right");
    const illustratedPage = bookPage?.parentElement.querySelector(".book-left");
    const reducedMotion = matchMedia("(prefers-reduced-motion: reduce)");
    let selectedTab = null;
    let activeTurn = null;
    tablist.setAttribute("role", "tablist");
    tabs.forEach((tab) => {
      const panel = document.querySelector(tab.hash);
      tab.setAttribute("role", "tab");
      tab.setAttribute("aria-controls", panel.id);
      panel.setAttribute("role", "tabpanel");
      panel.setAttribute("aria-labelledby", tab.id);
      panel.tabIndex = 0;
    });
    function endTurn() {
      if (!activeTurn) return;
      const { layer, animations, previousHeight } = activeTurn;
      activeTurn = null;
      animations.forEach((animation) => animation.cancel());
      layer.remove();
      bookPage.style.minHeight = previousHeight;
    }

    function printCopy(source) {
      const copy = source.cloneNode(true);
      copy.hidden = false;
      for (const element of [copy, ...copy.querySelectorAll("[id],[tabindex],[role],[data-copy]")]) {
        for (const attribute of ["id","tabindex","role","aria-labelledby","data-copy"]) {
          element.removeAttribute(attribute);
        }
      }
      return copy;
    }

    function part(className, parent) {
      const element = document.createElement("div");
      element.className = className;
      parent.append(element);
      return element;
    }

    function turnPaper(outgoing, incoming, forward, oldHeight) {
      const previousHeight = bookPage.style.minHeight;
      bookPage.style.minHeight = Math.max(oldHeight, bookPage.offsetHeight) + "px";
      const leftWidth = illustratedPage.offsetWidth;
      const width = bookPage.offsetWidth;
      const singlePage = illustratedPage.offsetTop !== bookPage.offsetTop;
      const ratio = singlePage ? 1 : leftWidth / width;
      const layer = part("book-motion", bookPage);
      layer.inert = true;
      layer.setAttribute("aria-hidden","true");
      layer.style.setProperty("--leaf-width", width + "px");
      layer.style.setProperty("--left-width", leftWidth + "px");
      layer.style.setProperty("--back-stretch", 1 / ratio);
      layer.style.setProperty("--print-top", incoming.offsetTop + "px");
      layer.style.setProperty("--print-left", incoming.offsetLeft + "px");
      layer.style.setProperty("--print-width", incoming.offsetWidth + "px");

      // The returning leaf carries the new instructions. The old page stays underneath it.
      if (!forward) {
        const underlay = part("leaf-underlay", layer);
        part("leaf-instructions", underlay).append(printCopy(outgoing));
      }
      const shadow = part("leaf-shadow", layer);
      const leaf = part("book-leaf", layer);
      const frontSource = forward ? outgoing : incoming;
      let tip;
      for (const bladeName of ["leaf-inner", "leaf-tip"]) {
        const blade = part("leaf-blade " + bladeName, leaf);
        if (bladeName === "leaf-tip") tip = blade;
        const front = part("leaf-face leaf-front", blade);
        const frontPrint = part("leaf-print", front);
        part("leaf-instructions", frontPrint).append(printCopy(frontSource));
        part("leaf-light", front);
        const back = part("leaf-face leaf-back", blade);
        const backPrint = part("leaf-print", back);
        if (!singlePage) backPrint.append(printCopy(illustratedPage));
        part("leaf-light", back);
      }

      const options = {
        duration: singlePage ? 500 : 550,
        easing: "cubic-bezier(.38,.04,.23,1)",
        direction: forward ? "normal" : "reverse",
        fill: "both",
      };
      const hinge = leaf.animate([
        {transform: "rotateY(0deg) scaleX(1)"},
        {transform: "rotateY(-179.9deg) scaleX(" + ratio + ")"},
      ], options);
      const curl = tip.animate([
        {transform: "rotateY(0deg)"},
        {offset:.31, transform: "rotateY(-15deg)"},
        {offset:.67, transform: "rotateY(8deg)"},
        {transform: "rotateY(0deg)"},
      ], options);
      const shade = shadow.animate([
        {opacity:0, transform:"scaleX(1)"},
        {offset:.25, opacity:.33, transform:"scaleX(.83) skewY(1.5deg)"},
        {offset:.47, opacity:.56, transform:"scaleX(.24) skewY(8deg)"},
        {offset:.56, opacity:.55, transform:"scaleX(-.27) skewY(-7deg)"},
        {offset:.8, opacity:.28, transform:"scaleX(" + (-.82 * ratio) + ")"},
        {opacity:0, transform:"scaleX(" + (-ratio) + ")"},
      ], options);
      const lighting = Array.from(leaf.querySelectorAll(".leaf-light")).map((light) =>
        light.animate([{opacity:0},{offset:.5,opacity:.25},{opacity:0}],options)
      );
      activeTurn = {layer, animations:[hinge,curl,shade,...lighting], previousHeight};
      hinge.onfinish = () => {
        if (activeTurn?.layer === layer) endTurn();
      };
    }

    function selectTab(tab, animate = true) {
      if (tab === selectedTab) return;
      endTurn();
      const previous = selectedTab;
      const oldHeight = bookPage?.offsetHeight;
      tabs.forEach((item) => {
        const selected = tab === item;
        item.tabIndex = selected ? 0 : -1;
        item.setAttribute("aria-selected", String(selected));
        document.querySelector(item.hash).hidden = !selected;
      });
      selectedTab = tab;
      if (animate && previous && illustratedPage && !reducedMotion.matches && typeof Element.prototype.animate === "function") {
        turnPaper(document.querySelector(previous.hash), document.querySelector(tab.hash),
          tabs.indexOf(tab) > tabs.indexOf(previous), oldHeight);
      }
    }
    const tabFromHash = () => tabs.find((item) => item.hash === location.hash);
    selectTab(tabFromHash() || tabs[0], false);
    window.addEventListener("hashchange", () => {
      const tab = tabFromHash();
      if (tab) selectTab(tab);
    });
    reducedMotion.addEventListener("change", endTurn);
    window.addEventListener("resize", endTurn, {passive:true});
    window.addEventListener("pagehide", endTurn);
    tabs.forEach((tab, index) => {
      tab.addEventListener("click", (event) => {
        event.preventDefault();
        selectTab(tab);
        try {
          history.replaceState(null, "", tab.hash);
        } catch {}
      });
      tab.addEventListener("keydown", (event) => {
        const nextIndex = {
          ArrowRight: (index + 1) % tabs.length,
          ArrowLeft: (index + tabs.length - 1) % tabs.length,
          Home: 0,
          End: tabs.length - 1,
        }[event.key];
        if (nextIndex === undefined) return;
        event.preventDefault();
        tabs[nextIndex].focus();
        tabs[nextIndex].click();
      });
    });
  }

  const status = document.querySelector(".player-count");
  if (status) {
    let statusUpdated = 0;
    let statusPending = false;
    async function refreshPlayers() {
      if (
        document.hidden ||
        statusPending ||
        Date.now() - statusUpdated < 60000
      )
        return;
      statusPending = true;
      const controller = new AbortController();
      const timeout = setTimeout(() => controller.abort(), 5000);
      try {
        const response = await fetch(
          "https://api.mcstatus.io/v2/status/java/play.desmp.nl",
          { signal: controller.signal },
        );
        if (!response.ok) throw new Error();
        const data = await response.json();
        if (typeof data.online !== "boolean") throw new Error();
        const count = data.players?.online;
        const label = !data.online
          ? "Server offline"
          : Number.isInteger(count)
            ? count + (count === 1 ? " speler online" : " spelers online")
            : "Server online";
        status.textContent = label;
        status.classList.toggle("offline", !data.online);
        status.hidden = false;
      } catch {
        status.hidden = true;
      } finally {
        statusUpdated = Date.now();
        statusPending = false;
        clearTimeout(timeout);
      }
    }
    refreshPlayers();
    window.setInterval(refreshPlayers, 65000);
    document.addEventListener("visibilitychange", refreshPlayers);
  }
  const header = document.querySelector(".site-header");
  const ambientScenes = document.querySelectorAll(".book-map, .campfire-art");
  if (ambientScenes.length && "IntersectionObserver" in window) {
    const visibleScenes = new Set();
    function setAmbientMotion(scene) {
      const running = !document.hidden && visibleScenes.has(scene);
      scene.style.setProperty("--ambient-play", running ? "running" : "paused");
    }
    const observer = new IntersectionObserver((entries) => {
      for (const entry of entries) {
        if (entry.isIntersecting) visibleScenes.add(entry.target);
        else visibleScenes.delete(entry.target);
        setAmbientMotion(entry.target);
      }
    });
    ambientScenes.forEach((scene) => observer.observe(scene));
    document.addEventListener("visibilitychange", () => visibleScenes.forEach(setAmbientMotion));
  }
  // Bookmarks from the old world switcher now open the matching homepage section.
  const url = new URL(location.href);
  const oldWorld = url.searchParams.get("wereld");
  if (["lifesteal", "events"].includes(oldWorld) && (!url.hash || url.hash === "#atlas")) {
    const destination = document.querySelector(".world-feature#" + oldWorld);
    if (destination) {
      url.searchParams.delete("wereld");
      url.hash = oldWorld;
      try { history.replaceState(history.state, "", url); } catch {}
      destination.scrollIntoView({behavior: "instant"});
    }
  }
  const sections = Array.from(document.querySelectorAll("#atlas, #bestemmingen, #spelgids, #community"));
  const sectionLinks = navigation.querySelectorAll('[data-section][href^="#"]');
  function updateNavigation() {
    header.classList.toggle("is-scrolled", window.scrollY > 24);
    if (sectionLinks.length && sections.length) {
      const point = Math.min(window.innerHeight * 0.35, 220);
      const atBottom = Math.ceil(window.scrollY + window.innerHeight) >= document.documentElement.scrollHeight;
      const current = atBottom ? sections[sections.length - 1] :
        sections.filter((section) => section.getBoundingClientRect().top <= point).pop() || sections[0];
      sectionLinks.forEach((link) => {
        const active =
          link.dataset.section ===
          (current.id === "atlas" ? "bestemmingen" : current.id);
        link.classList.toggle("current", active);
        if (active) link.setAttribute("aria-current", "location");
        else link.removeAttribute("aria-current");
      });
    }
  }
  let scrollFrame = 0;
  window.addEventListener("scroll", () => {
    if (scrollFrame) return;
    scrollFrame = requestAnimationFrame(() => {
      updateNavigation();
      scrollFrame = 0;
    });
  }, { passive: true });
  window.addEventListener("pageshow", updateNavigation);
  updateNavigation();
})();
