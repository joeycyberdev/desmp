(() => {
  const stages = [];
  const reduced = matchMedia("(prefers-reduced-motion: reduce)");
  const fileMode = location.protocol === "file:";
  const clamp = (n, low, high) => Math.max(low, Math.min(high, n));
  function smooth(a, b, value) {
    const f = clamp((value - a) / (b - a), 0, 1);
    return f * f * (3 - 2 * f);
  }

  const fighters = [
    {
      file: "scharlaken",
      id: "lifesteal-red",
      group: "life-red",
      clip: "Duel",
    },
    {
      file: "amethist",
      id: "lifesteal-violet",
      group: "life-violet",
      clip: "Duel",
    },
  ];
  const runner = {
    file: "springer",
    id: "events-runner",
    group: "event-runner",
    clip: "Sprong",
  };
  for (const element of document.querySelectorAll(
    ".play-hero .mode-stage[data-stage]",
  )) {
    const key = element.dataset.stage;
    const hero = element.closest(".play-hero");
    const plate = hero.querySelector('img[data-clean-scene="' + key + '"]');
    const canvas = element.querySelector("canvas.mode-canvas");
    if (!plate || !canvas || !["lifesteal", "events"].includes(key)) continue;
    stages.push({
      key,
      hero,
      element,
      plate,
      canvas,
      cast: key === "lifesteal" ? fighters : [runner],
      actors: [],
      loading: null,
      failed: false,
      replayPending: false,
      time: key === "lifesteal" ? 3.417 : 0.43,
      playTo: null,
      near: false,
      visible: false,
      frame: 0,
      previous: 0,
      nextFrame: 0,
      renderer: null,
    });
  }
  if (!stages.length) return;
  let T, library;
  const scriptUrls = new Map();
  function loadScript(url) {
    if (window.DeSMPResources?.loadScript)
      return window.DeSMPResources.loadScript(url);
    if (!scriptUrls.has(url))
      scriptUrls.set(
        url,
        new Promise((resolve, reject) => {
          const tag = document.createElement("script");
          tag.src = url;
          tag.onload = resolve;
          tag.onerror = reject;
          document.head.append(tag);
        }),
      );
    return scriptUrls.get(url);
  }
  const selected = (record) => record.hero.dataset.worldActive === record.key;
  const allowed = (record) =>
    !document.hidden && record.visible && selected(record);
  const paused = (record) => record.hero.dataset.motionPaused === "true";
  function cancel(record) {
    cancelAnimationFrame(record.frame);
    record.frame = 0;
    record.previous = 0;
    record.nextFrame = 0;
  }
  function requestPaint(record) {
    if (!record.frame && allowed(record) && record.scene && !record.failed)
      record.frame = requestAnimationFrame((now) => draw(record, now));
  }
  function libraryReady() {
    return (library ??= Promise.all([
      window.NpcThree || loadScript("assets/npc-three.min.js"),
      fileMode && !window.DeSMPLocalModels
        ? loadScript("assets/cast-file-data.js")
        : null,
    ]).then(() => {
      T = window.NpcThree;
    }));
  }
  function createRenderer(record) {
    const renderer = new T.WebGLRenderer({
      canvas: record.canvas,
      alpha: true,
      antialias: true,
      powerPreference: "high-performance",
    });
    renderer.setClearColor(0x000000, 0);
    renderer.outputColorSpace = T.SRGBColorSpace;
    renderer.toneMapping = T.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.08;
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = T.PCFSoftShadowMap;
    record.canvas.addEventListener("webglcontextlost", () => {
      record.failed = true;
      cancel(record);
      delete record.element.dataset.ready;
      delete record.hero.dataset[record.key + "Ready"];
      if (record.button) record.button.disabled = true;
    });
    return renderer;
  }
  async function loadActor(spec, renderer) {
    const loader = new T.GLTFLoader();
    let gltf;
    if (fileMode) {
      const bytes = Uint8Array.from(
        atob(window.DeSMPLocalModels[spec.file]),
        (c) => c.charCodeAt(0),
      );
      gltf = await loader.parseAsync(bytes.buffer, "");
    } else gltf = await loader.loadAsync("assets/npcs/" + spec.file + ".glb");
    const model = gltf.scene,
      group = new T.Group();
    group.name = spec.group;
    group.add(model);
    let head;
    model.traverse((node) => {
      if (node.isBone && /^(Head|Hoofd)$/i.test(node.name)) head = node;
      if (!node.isMesh) return;
      node.castShadow = true;
      node.receiveShadow = true;
      for (const mat of Array.isArray(node.material)
        ? node.material
        : [node.material]) {
        if (!mat.map) continue;
        mat.map.magFilter = T.NearestFilter;
        mat.map.minFilter = T.NearestMipmapLinearFilter;
        mat.map.anisotropy = Math.min(
          8,
          renderer.capabilities.getMaxAnisotropy(),
        );
        mat.map.needsUpdate = true;
      }
    });
    // Keep Blender's foot origin and native dimensions. A sword raised above
    // the head must not change the scale or shift the stance to either side.
    const mixer = new T.AnimationMixer(model);
    const clip = gltf.animations.find((item) => item.name === spec.clip);
    if (!clip || !head)
      throw new Error("Missing animation or head: " + spec.file);
    mixer.clipAction(clip).play();
    return {
      spec,
      group,
      model,
      mixer,
      clip,
      head,
      anchor: new T.Vector3(),
      tip: model.getObjectByName("SwordTip"),
      guard: model.getObjectByName("SwordGuard"),
    };
  }
  function lighting(scene, duel) {
    scene.add(
      new T.HemisphereLight(
        duel ? 0xffdacf : 0xfff5d9,
        duel ? 0x8276a4 : 0x8bcbaa,
        1.75,
      ),
    );
    const sun = new T.DirectionalLight(duel ? 0xffb673 : 0xffe0a4, 2.66);
    sun.position.set(-3.2, 6, 4.5);
    sun.castShadow = true;
    sun.shadow.mapSize.set(1024, 1024);
    sun.shadow.normalBias = 0.009;
    Object.assign(sun.shadow.camera, {
      left: -5,
      right: 5,
      top: 4,
      bottom: -4,
      near: 0.3,
      far: 16,
    });
    scene.add(sun);
    const rim = new T.DirectionalLight(duel ? 0xcb90ff : 0xb5ddff, 1.5);
    rim.position.set(4, 3, -4);
    scene.add(rim);
  }
  function makeBits(count, palette) {
    const geometry = new T.BoxGeometry(1, 1, 1);
    const mats = palette.map((color) => new T.MeshBasicMaterial({ color }));
    const bits = new T.Group();
    for (let i = 0; i < count; i++)
      bits.add(new T.Mesh(geometry, mats[i % mats.length]));
    return bits;
  }
  function createDuel(record) {
    const floor = new T.Mesh(
      new T.PlaneGeometry(12, 9),
      new T.ShadowMaterial({
        color: 0x211d30,
        opacity: 0.35,
        depthWrite: false,
      }),
    );
    floor.rotation.x = -Math.PI / 2;
    floor.position.y = -0.012;
    floor.receiveShadow = true;
    record.scene.add(floor);
    record.bits = makeBits(13, [0xffdf80, 0xffa240, 0xffeee1, 0xffdaaa]);
    record.scene.add(record.bits);
    // Both rigs already carry the fencer's travel and the foot plants.
    // Their shared authored stage sets the distance and turn of the two bases.
    const turn = (62 * Math.PI) / 180;
    const [red, violet] = record.actors;
    red.group.position.x = -0.86;
    red.group.rotation.y = turn;
    violet.group.position.x = 0.86;
    violet.group.rotation.y = -turn;
    const cues = [
      { time: 21 / 24, duration: 0.18, spread: 1 },
      { time: 35 / 24, duration: 0.14, spread: 0.72 },
      { time: 66 / 24, duration: 0.17, spread: 0.84 },
      { time: 81 / 24, duration: 0.21, spread: 1.1 },
    ];
    record.impacts = cues.map((cue) => {
      for (const actor of record.actors) actor.mixer.setTime(cue.time);
      record.scene.updateMatrixWorld(true);
      return { ...cue, point: clashPoint(red, violet) };
    });
  }
  function clashPoint(red, violet) {
    if (!red.guard || !red.tip || !violet.guard || !violet.tip) return null;
    const start = red.guard.getWorldPosition(new T.Vector3());
    const other = violet.guard.getWorldPosition(new T.Vector3());
    const blade = red.tip.getWorldPosition(new T.Vector3()).sub(start);
    const parry = violet.tip.getWorldPosition(new T.Vector3()).sub(other);
    // Closest points on the two finite blade segments in this baked contact pose.
    const delta = start.clone().sub(other);
    const a = blade.lengthSq(), b = blade.dot(parry), c = parry.lengthSq();
    const d = blade.dot(delta), e = parry.dot(delta);
    const determinant = a * c - b * b;
    let along = determinant > 1e-6 ? clamp((b * e - c * d) / determinant, 0, 1) : 0.5;
    const across = clamp((b * along + e) / c, 0, 1);
    along = clamp((b * across - d) / a, 0, 1);
    return start.addScaledVector(blade, along).lerp(other.addScaledVector(parry, across), 0.5);
  }
  function poseDuel(record, time) {
    const t = time % record.actors[0].clip.duration;
    for (const actor of record.actors) actor.mixer.setTime(t);
    const hit = record.impacts.find((cue) => t >= cue.time && t < cue.time + cue.duration);
    record.bits.visible = Boolean(hit?.point);
    if (!record.bits.visible) return;
    const phase = (t - hit.time) / hit.duration;
    record.bits.position.copy(hit.point);
    record.bits.children.forEach((bit, i) => {
      const angle = i * 2.39996 + hit.time;
      const travel = (0.17 + (i % 4) * 0.075) * phase * hit.spread;
      bit.position.set(
        Math.cos(angle) * travel,
        Math.sin(angle) * travel + 0.15 * phase - 0.18 * phase * phase,
        0.02 + Math.cos(angle * 2) * travel * 0.35,
      );
      const size = (1 - phase) * (0.03 + (i % 3) * 0.01);
      bit.scale.set(size * 1.55, size * 0.73, size * 0.74);
      bit.rotation.z = angle;
    });
  }

  function textureFace(top, renderer) {
    const c = document.createElement("canvas");
    c.width = c.height = 32;
    const g = c.getContext("2d");
    const paint = (color, x, y, w, h) => {
      g.fillStyle = color;
      g.fillRect(x, y, w, h);
    };
    // Original 32-pixel TNT skin. The letters use hand-plotted square glyphs.
    paint("#bb3221", 0, 0, 32, 32);
    for (let x = 0; x < 32; x += 4) {
      paint(x % 8 === 0 ? "#ed6841" : "#d95232", x, 0, 3, 32);
      paint("#933021", x + 3, 0, 1, 32);
      for (let y = (x * 3) % 7; y < 32; y += 7)
        paint("#ef7950", x + 1, y, 1, 2);
    }
    if (top) {
      for (let y = 0; y < 32; y += 8)
        for (let x = 0; x < 32; x += 8) {
          paint("#7f2b21", x, y, 8, 1);
          paint("#9a3424", x, y, 1, 8);
          paint("#f47c49", x + 1, y + 1, 5, 3);
          paint("#c8492a", x + 2, y + 4, 5, 3);
          paint("#953725", x + 3, y + 3, 2, 2);
        }
      paint("#764936", 13, 13, 7, 7);
      paint("#484336", 15, 14, 3, 4);
    } else {
      paint("#bd9e7e", 0, 9, 32, 1);
      paint("#fff0c8", 0, 10, 32, 12);
      paint("#e4cfaa", 0, 21, 32, 1);
      paint("#713426", 0, 22, 32, 1);
      const glyphs = [
        "111/010/010/010/010",
        "1001/1101/1011/1001/1001",
        "111/010/010/010/010",
      ];
      let left = 4;
      for (const letter of glyphs) {
        const rows = letter.split("/");
        rows.forEach((row, y) =>
          [...row].forEach((pixel, x) => {
            if (pixel === "1") paint("#33261e", left + 2 * x, 11 + 2 * y, 2, 2);
          }),
        );
        left += rows[0].length * 2 + 2;
      }
    }
    const tex = new T.CanvasTexture(c);
    tex.colorSpace = T.SRGBColorSpace;
    tex.magFilter = T.NearestFilter;
    tex.minFilter = T.NearestMipmapLinearFilter;
    tex.anisotropy = Math.min(8, renderer.capabilities.getMaxAnisotropy());
    return tex;
  }
  function createRun(record) {
    const geom = new T.BoxGeometry(1, 1, 1);
    const side = new T.MeshStandardMaterial({
      map: textureFace(false, record.renderer),
      roughness: 0.94,
    });
    const lid = new T.MeshStandardMaterial({
      map: textureFace(true, record.renderer),
      roughness: 0.96,
    });
    const floorMats = [side, side, lid, lid, side, side];
    record.tiles = Array.from({ length: 5 }, () => {
      const block = new T.Mesh(geom, floorMats);
      block.name = "TNT";
      block.scale.set(1.05, 0.88, 1.1);
      block.receiveShadow = block.castShadow = true;
      record.scene.add(block);
      return block;
    });
    record.debris = makeBits(
      18,
      [0xb52e22, 0xfb6541, 0x8d3229, 0xffcf99, 0x9c3323],
    );
    record.scene.add(record.debris);
  }
  const spacing = 1.58;
  const tops = [0, 0.09, 0.02, 0.15, 0.04, 0.13];
  const lanes = [0.24, -0.13, -0.34, -0.09, 0.22, 0.36];
  const courseIndex = (i) => ((i % tops.length) + tops.length) % tops.length;
  function poseRun(record, time) {
    const segment = time / 1.2,
      i = Math.floor(segment),
      phase = segment - i;
    const a = courseIndex(i),
      b = courseIndex(i + 1);
    const u = clamp((phase - 0.17) / (0.84 - 0.17), 0, 1);
    const step = smooth(0, 1, u);
    // Camera follows a little after takeoff so each jump travels visibly in
    // frame. Using a scrolling local origin keeps roundoff and draw cost flat.
    const follow = smooth(0.46, 1, phase);
    const offset = -0.76;
    const x = (step - follow) * spacing + offset;
    const y = tops[a] + (tops[b] - tops[a]) * step + 4 * u * (1 - u) * 0.86;
    const z = lanes[a] + (lanes[b] - lanes[a]) * step;
    const actor = record.actors[0];
    actor.mixer.setTime(phase * actor.clip.duration);
    actor.group.position.set(x, y, z);
    actor.group.rotation.y = 0.94 + (lanes[a] - lanes[b]) * 0.25;
    for (let n = 0; n < record.tiles.length; n++) {
      const number = i + n - 1;
      const age = segment - number;
      const block = record.tiles[n],
        idx = courseIndex(number);
      block.userData.tile = number;
      block.visible = age <= 0.47;
      if (!block.visible) continue;
      const collapse = smooth(0.25, 0.49, age);
      block.position.set(
        (n - 1 - follow) * spacing + offset,
        tops[idx] - 0.44 - collapse * 0.87,
        lanes[idx],
      );
      block.rotation.z = collapse * 0.26 * (number % 2 ? 1 : -1);
      block.rotation.x = collapse * 0.14;
      block.rotation.y = -0.15 + Math.sin(number * 2.14) * 0.055;
      block.scale.set(
        1.05 * (1 - 0.18 * collapse),
        0.88 * (1 - 0.36 * collapse),
        1.1 * (1 - 0.18 * collapse),
      );
    }
    const bits = record.debris;
    const crumble = clamp((phase - 0.27) / 0.59, 0, 1);
    bits.visible = crumble > 0 && crumble < 1;
    if (bits.visible) {
      bits.position.set(offset - follow * spacing, tops[a] - 0.22, lanes[a]);
      bits.children.forEach((bit, n) => {
        const dx = ((n % 3) - 1) * 0.32,
          dy = (Math.floor(n / 3) % 2) * 0.26 - 0.2,
          dz = (Math.floor(n / 6) - 1) * 0.32;
        bit.position.set(
          dx * (1 + crumble * 1.3),
          dy +
            0.16 * Math.sin(crumble * Math.PI) -
            crumble * crumble * (1 + (n % 4) * 0.16),
          dz * (1 + crumble * 1.1),
        );
        const size = (0.13 + (n % 4) * 0.035) * (1 - crumble);
        bit.scale.set(size * 1.1, size * 0.9, size);
        bit.rotation.set(
          crumble * n * 0.14,
          crumble * (n % 4) * 0.5,
          crumble * 0.79,
        );
      });
    }
  }
  function arrange(record) {
    const rect = record.element.getBoundingClientRect();
    if (!rect.width || !rect.height) return false;
    const aspect = rect.width / rect.height,
      duel = record.key === "lifesteal";
    const phone = matchMedia("(max-width:680px)").matches;
    const padding = phone ? (duel ? 1.13 : 1.05) : 1;
    const h = Math.max(duel ? 3.11 : 4.19, (duel ? 4.24 : 5.25) / aspect) * padding;
    const centre = duel ? (phone ? 1.48 : 1.18) : 1.21;
    record.camera.position.set(0, centre + (duel ? 1.9 : 2.55), 10);
    record.camera.lookAt(0, centre, 0);
    Object.assign(record.camera, {
      left: (-h * aspect) / 2,
      right: (h * aspect) / 2,
      top: h / 2,
      bottom: -h / 2,
    });
    record.camera.updateProjectionMatrix();
    record.camera.updateMatrixWorld();
    const dpr = Math.min(
      Math.max(1.3, window.devicePixelRatio || 1),
      2.25,
      2304 / rect.width,
    );
    record.renderer.setPixelRatio(dpr);
    record.renderer.setSize(rect.width, rect.height, false);
    return true;
  }
  function replay(record) {
    if (record.failed || paused(record) || !selected(record)) return;
    record.replayPending = true;
    const rect = record.element.getBoundingClientRect();
    const header = document.querySelector(".site-header");
    const above = Math.max(0, header?.getBoundingClientRect().bottom || 0);
    const visibleHeight = Math.min(rect.bottom, innerHeight) - Math.max(rect.top, above);
    if (visibleHeight < Math.min(rect.height * 0.6, innerHeight * 0.45))
      record.element.scrollIntoView({ block: "center", behavior: "instant" });
    requestPaint(record);
  }
  function addReplay(record) {
    const dock = record.hero.querySelector(".mode-replays");
    if (!dock || !record.hero.classList.contains("play-detail")) return;
    const button = document.createElement("button");
    button.type = "button";
    button.disabled = paused(record);
    button.className = "mode-replay";
    button.dataset.replayWorld = record.key;
    button.title = record.key === "lifesteal" ? "Duel herhalen" : "Sprong herhalen";
    button.setAttribute("aria-label", button.title);
    button.innerHTML =
      '<svg viewBox="0 0 20 20" aria-hidden="true" width="17" height="17" fill="none" stroke="currentColor" stroke-width="2"><path d="M3 3v5h5"/><path d="M3.5 8A7 7 0 1 1 3 12"/></svg>';
    dock.append(button);
    button.addEventListener("click", () => replay(record));
    record.button = button;
  }
  function draw(record, now) {
    record.frame = 0;
    if (!allowed(record) || !record.scene || record.failed) return;
    const restarted = record.replayPending && !paused(record);
    if (restarted) {
      record.replayPending = false;
      record.time = record.key === "lifesteal" ? 0.19 : 0.08;
      record.previous = record.nextFrame = 0;
      if (reduced.matches)
        record.playTo = record.time + (record.key === "lifesteal" ? 4 : 1.2);
    }
    const playing =
      !paused(record) && (!reduced.matches || record.playTo !== null);
    // Several sections can be visible at once on a high-refresh-rate display.
    if (playing && now + 0.5 < record.nextFrame) {
      requestPaint(record);
      return;
    }
    const interval = 1000 / 60;
    record.nextFrame += interval;
    if (record.nextFrame <= now) record.nextFrame = now + interval;
    const dt = record.previous
      ? Math.min((now - record.previous) / 1000, 0.1)
      : 0;
    record.previous = now;
    if (playing) record.time += dt;
    if (record.playTo !== null && record.time >= record.playTo) {
      record.time = record.playTo;
      record.playTo = null;
    }
    if (record.key === "lifesteal") poseDuel(record, record.time);
    else poseRun(record, record.time);
    record.renderer.render(record.scene, record.camera);
    record.actors.forEach((actor) => {
      if (record.key === "events") {
        // The runner's mouth is 2.4 skin pixels above the neck and four forward.
        actor.head.localToWorld(actor.anchor.set(0, 0.15, 0.25));
      } else {
        actor.head.getWorldPosition(actor.anchor);
        actor.anchor.y += 0.53;
      }
      actor.anchor.project(record.camera);
    });
    if (record.element.dataset.ready !== "true") {
      record.element.dataset.ready = "true";
      record.hero.dataset[record.key + "Ready"] = "true";
    }
    record.onPose?.();
    if (restarted) {
      const speaker = record.key === "lifesteal" ? "lifesteal-red" : "events-runner";
      queueMicrotask(() =>
        record.element.dispatchEvent(
          new CustomEvent("desmp:speak", { bubbles: true, detail: { speaker } }),
        ),
      );
    }
    if (playing && (!reduced.matches || record.playTo !== null))
      requestPaint(record);
  }
  async function prepare(record) {
    await Promise.all([libraryReady(), record.plate.decode()]);
    record.renderer = createRenderer(record);
    const actors = await Promise.all(
      record.cast.map((spec) => loadActor(spec, record.renderer)),
    );
    record.scene = new T.Scene();
    record.camera = new T.OrthographicCamera(-3, 3, 2, -2, 0.1, 30);
    record.actors = actors;
    actors.forEach((actor) => record.scene.add(actor.group));
    lighting(record.scene, record.key === "lifesteal");
    if (record.key === "lifesteal") createDuel(record);
    else createRun(record);
    arrange(record);
    requestPaint(record);
  }
  function refresh(record) {
    cancel(record);
    if (record.button) record.button.disabled = record.failed || paused(record);
    if (record.failed || document.hidden || !record.near || !selected(record))
      return;
    if (!record.loading)
      record.loading = prepare(record).catch(() => {
        record.failed = true;
        record.renderer?.dispose();
        delete record.hero.dataset[record.key + "Ready"];
        delete record.element.dataset.ready;
        if (record.button) record.button.disabled = true;
      });
    else requestPaint(record);
  }
  window.DeSMPModeStage = {
    onPose(hero, listener) {
      const record = stages.find((item) => item.hero === hero && selected(item));
      if (!record) return;
      record.onPose = listener;
      return () => {
        if (record.onPose === listener) record.onPose = null;
      };
    },
    anchor(id, hero) {
      const record = stages.find(
        (r) =>
          (!hero || r.hero === hero) &&
          allowed(r) &&
          r.element.dataset.ready === "true" &&
          r.cast.some((spec) => spec.id === id),
      );
      const actor = record?.actors.find((item) => item.spec.id === id);
      return actor
        ? { x: 0.5 + actor.anchor.x * 0.5, y: 0.5 - actor.anchor.y * 0.5 }
        : null;
    },
  };
  for (const record of stages) {
    addReplay(record);
    const update = () => refresh(record);
    const resize = () => {
      if (!record.scene || record.failed) return;
      arrange(record);
      requestPaint(record);
    };
    new MutationObserver(update).observe(record.hero, {
      attributes: true,
      attributeFilter: ["data-world-active", "data-motion-paused"],
    });
    document.addEventListener("visibilitychange", update);
    reduced.addEventListener("change", () => {
      record.playTo = null;
      update();
    });
    if ("ResizeObserver" in window)
      new ResizeObserver(resize).observe(record.element);
    else window.addEventListener("resize", resize);
    if ("IntersectionObserver" in window) {
      new IntersectionObserver(
        ([entry]) => {
          record.near = entry.isIntersecting;
          update();
        },
        { rootMargin: "220px 0px" },
      ).observe(record.element);
      new IntersectionObserver(([entry]) => {
        record.visible = entry.isIntersecting;
        update();
      }).observe(record.element);
    } else {
      record.near = record.visible = true;
      update();
    }
  }
})();
