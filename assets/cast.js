(() => {
  // The homepage scenes share the engine and embedded models when they load together.
  if (!window.DeSMPResources) {
    const scripts = new Map();
    window.DeSMPResources = {
      loadScript(url) {
        const absolute = new URL(url, document.baseURI).href;
        if (!scripts.has(absolute)) {
          const promise = new Promise((resolve, reject) => {
            const script = document.createElement("script");
            script.src = absolute;
            script.onload = resolve;
            script.onerror = () => {
              scripts.delete(absolute);
              script.remove();
              reject(new Error("Could not load " + url));
            };
            document.head.append(script);
          });
          scripts.set(absolute, promise);
        }
        return scripts.get(absolute);
      },
    };
  }
  const stage = document.querySelector(".cast-stage");
  const hero = stage?.closest(".play-hero");
  const canvas = stage?.querySelector("#hero-cast");
  const targets = stage?.querySelector(".cast-targets");
  const background = hero?.querySelector(".clean-world");
  const survival = hero?.querySelector('img[data-scene="survival"]');
  if (!stage || !canvas || !targets || !background || !survival) return;
  const localFile = location.protocol === "file:";

  // All three GLBs come from the same Blender scene, facing +Z.
  const cast = [
    {
      id: "verkenner",
      label: "Laat de verkenner zwaaien",
      action: "Zwaaien",
      height: 2.02,
      x: -1.28,
      z: -0.67,
      yaw: 0.32,
      offset: 1.75,
    },
    {
      id: "mijnwerker",
      label: "Hak met het houweel",
      action: "Hakken",
      height: 2.72,
      x: 0.32,
      z: 0.18,
      yaw: -0.22,
      offset: 0.4,
    },
    {
      id: "vos",
      label: "Laat de vos snuffelen",
      action: "Snuffelen",
      height: 1.02,
      x: 1.69,
      z: 0.72,
      yaw: -0.94,
      offset: 0.73,
    },
  ];
  const reduced = matchMedia("(prefers-reduced-motion: reduce)");
  const portrait = matchMedia("(max-width: 680px) and (orientation: portrait)");
  let T,
    renderer,
    scene,
    camera,
    rays,
    ground,
    width = 0,
    height = 0;
  let visible = true,
    loading = false,
    ready = false,
    lost = false;
  let frame = 0,
    previous = 0,
    elapsed = 0,
    nextGesture = 6.5,
    gesture = 0;
  const models = [];
  const canPaint = () =>
    ready &&
    !lost &&
    visible &&
    !document.hidden &&
    survival.dataset.active !== "false";

  function stop() {
    cancelAnimationFrame(frame);
    frame = 0;
    previous = 0;
  }
  function drawSoon() {
    if (!frame && canPaint()) frame = requestAnimationFrame(draw);
  }
  function targetPosition(actor) {
    const focus = actor.focus;
    if (actor.head) {
      actor.head.getWorldPosition(focus);
      focus.y += actor.config.id === "vos" ? 0.16 : 0.18;
    } else {
      focus.set(
        actor.group.position.x,
        actor.config.height * 0.76,
        actor.group.position.z,
      );
    }
    focus.project(camera);
    const left = ((focus.x * 0.5 + 0.5) * 100).toFixed(2) + "%";
    const top = ((0.5 - focus.y * 0.5) * 100).toFixed(2) + "%";
    if (left !== actor.button.style.left) actor.button.style.left = left;
    if (top !== actor.button.style.top) actor.button.style.top = top;
  }
  function action(actor, explicit) {
    if (!canPaint() || hero.dataset.motionPaused === "true" || actor.playing)
      return;
    actor.idle.stop();
    actor.perform.reset().setLoop(T.LoopOnce, 1);
    actor.perform.clampWhenFinished = true;
    actor.perform.play();
    actor.playing = true;
    if (explicit) stage.dataset.action = actor.config.id;
    nextGesture = elapsed + 13;
    drawSoon();
  }
  function draw(now) {
    frame = 0;
    if (!canPaint()) {
      previous = 0;
      return;
    }
    const raw = previous ? now - previous : 0;
    const delta = Math.min(raw / 1000, 0.065);
    previous = now;
    const motionAllowed = !reduced.matches;
    const paused = hero.dataset.motionPaused === "true";
    if (motionAllowed && !paused) {
      elapsed += delta;
      if (elapsed > nextGesture && !models.some((m) => m.playing)) {
        const order = [2, 0, 1];
        action(models[order[gesture++ % order.length]], false);
      }
    }
    for (const actor of models)
      if (!paused && (motionAllowed || actor.playing))
        actor.mixer.update(delta);
    renderer.render(scene, camera);
    models.forEach(targetPosition);
    if (!paused && (motionAllowed || models.some((m) => m.playing))) drawSoon();
    else previous = 0;
  }
  function size() {
    if (!renderer) return;
    const bounds = stage.getBoundingClientRect();
    if (!bounds.width || !bounds.height) return;
    width = bounds.width;
    height = bounds.height;
    // Render fine silhouettes and equipment at native HiDPI resolution, with
    // supersampling on 1x screens. The fixed 4 MP budget only limits large canvases.
    const density = Math.min(
      Math.max(1.75, devicePixelRatio || 1),
      3,
      Math.sqrt(4_200_000 / (width * height)),
    );
    renderer.setDrawingBufferSize(width, height, density);
    const aspect = width / height;
    // This view includes the miner's backswing, the explorer's extended hand,
    // the fox's tail and contact shadows. Keep it steady through every gesture.
    const mobile = portrait.matches;
    const worldHeight = mobile ? 5.25 / aspect : Math.max(3.78, 5.45 / aspect);
    const centerX = mobile ? 0.28 : 0.44;
    const centerY = mobile ? 1.51 : 1.58;
    camera.position.set(centerX, centerY + (mobile ? 1.85 : 1.18), 11);
    camera.lookAt(centerX, centerY, 0);
    camera.left = (-worldHeight * aspect) / 2;
    camera.right = -camera.left;
    camera.top = worldHeight / 2;
    camera.bottom = -camera.top;
    camera.updateProjectionMatrix();
    camera.updateMatrixWorld();
    models.forEach(targetPosition);
    drawSoon();
  }
  function pointerActor(event) {
    if (!canPaint()) return null;
    const bounds = canvas.getBoundingClientRect();
    const ndc = new T.Vector2(
      ((event.clientX - bounds.left) / bounds.width) * 2 - 1,
      1 - ((event.clientY - bounds.top) / bounds.height) * 2,
    );
    rays.setFromCamera(ndc, camera);
    const hits = rays.intersectObjects(
      models.map((a) => a.group),
      true,
    );
    return hits.length
      ? models.find((a) => a.config.id === hits[0].object.userData.castMember)
      : null;
  }
  function hover(actor) {
    canvas.style.cursor = actor ? "pointer" : "";
    for (const a of models)
      a.button.classList.toggle("is-hovered", a === actor);
  }
  async function load() {
    if (
      loading ||
      lost ||
      ready ||
      !visible ||
      document.hidden ||
      survival.dataset.active === "false"
    )
      return;
    loading = true;
    try {
      await Promise.all([
        background.decode(),
        window.NpcThree ||
          window.DeSMPResources.loadScript("assets/npc-three.min.js"),
        localFile && !window.DeSMPLocalModels
          ? window.DeSMPResources.loadScript("assets/cast-file-data.js")
          : null,
      ]);
      T = window.NpcThree;
      renderer = new T.WebGLRenderer({
        canvas,
        alpha: true,
        antialias: true,
        powerPreference: "high-performance",
      });
      renderer.setClearColor(0x000000, 0);
      renderer.outputColorSpace = T.SRGBColorSpace;
      renderer.toneMapping = T.ACESFilmicToneMapping;
      renderer.toneMappingExposure = 1.03;
      renderer.shadowMap.enabled = true;
      renderer.shadowMap.type = T.PCFSoftShadowMap;
      scene = new T.Scene();
      const hemi = new T.HemisphereLight(0xe0f0ff, 0x9aab77, 1.62);
      scene.add(hemi);
      const sun = new T.DirectionalLight(0xffefce, 2.95);
      sun.position.set(-2.65, 7.8, 3.7);
      sun.castShadow = true;
      sun.shadow.mapSize.set(2048, 2048);
      sun.shadow.normalBias = 0.006;
      sun.shadow.bias = -0.0001;
      Object.assign(sun.shadow.camera, {
        left: -4,
        right: 4,
        top: 4,
        bottom: -4,
        near: 0.1,
        far: 17,
      });
      sun.shadow.camera.updateProjectionMatrix();
      scene.add(sun);
      const rim = new T.DirectionalLight(0xc9e6ff, 0.95);
      rim.position.set(4, 3, -4);
      scene.add(rim);
      ground = new T.Mesh(
        new T.PlaneGeometry(15, 12),
        new T.ShadowMaterial({
          color: 0x16210b,
          opacity: 0.37,
          depthWrite: false,
        }),
      );
      ground.rotation.x = -Math.PI / 2;
      ground.position.y = -0.006;
      ground.receiveShadow = true;
      scene.add(ground);
      camera = new T.OrthographicCamera(-3, 3, 2, -2, 0.1, 40);
      camera.position.set(0, 2.45, 11);
      camera.lookAt(0, 1.27, 0);
      rays = new T.Raycaster();
      const loader = new T.GLTFLoader();
      const assets = await Promise.all(
        cast.map((item) => {
          if (!localFile)
            return loader.loadAsync("assets/npcs/" + item.id + ".glb");
          const encoded = atob(window.DeSMPLocalModels[item.id]);
          const buffer = Uint8Array.from(encoded, (ch) =>
            ch.charCodeAt(0),
          ).buffer;
          return loader.parseAsync(buffer, "");
        }),
      );
      for (const [index, gltf] of assets.entries()) {
        const config = cast[index],
          object = gltf.scene;
        object.updateMatrixWorld(true);
        const box = new T.Box3().setFromObject(object, true);
        const bounds = box.getSize(new T.Vector3()),
          centre = box.getCenter(new T.Vector3());
        const scale = config.height / bounds.y;
        object.scale.setScalar(scale);
        object.position.set(
          -centre.x * scale,
          -box.min.y * scale,
          -centre.z * scale,
        );
        const group = new T.Group();
        group.position.set(config.x, 0, config.z);
        group.rotation.y = config.yaw;
        group.add(object);
        scene.add(group);
        object.traverse((node) => {
          if (!node.isMesh) return;
          node.receiveShadow = true;
          node.castShadow = true;
          node.userData.castMember = config.id;
        });
        const mixer = new T.AnimationMixer(object);
        const idleClip = gltf.animations.find((c) =>
          /Idle|Nieuwsgierig/i.test(c.name),
        );
        const actionClip = gltf.animations.find(
          (c) => c.name === config.action,
        );
        if (!idleClip || !actionClip)
          throw new Error("Missing cast animations");
        const idle = mixer.clipAction(idleClip);
        idle.play();
        idle.time = config.offset % idleClip.duration;
        mixer.update(0);
        const button = document.createElement("button");
        button.className = "cast-target";
        button.type = "button";
        button.dataset.character = config.id;
        button.dataset.speaker = config.id;
        button.setAttribute("aria-label", config.label);
        const tooltip = document.createElement("span");
        tooltip.className = "cast-tooltip";
        tooltip.textContent = config.label;
        tooltip.setAttribute("aria-hidden", "true");
        button.append(tooltip);
        targets.append(button);
        const actor = {
          config,
          group,
          mixer,
          idle,
          perform: mixer.clipAction(actionClip),
          playing: false,
          button,
          focus: new T.Vector3(),
          head: null,
        };
        object.traverse((n) => {
          if (n.isBone && /^(Head|Hoofd)$/i.test(n.name)) actor.head = n;
        });
        models.push(actor);
        mixer.addEventListener("finished", (e) => {
          if (e.action !== actor.perform) return;
          actor.perform.stop();
          actor.idle.reset().play();
          actor.playing = false;
          if (stage.dataset.action === config.id) delete stage.dataset.action;
          if (reduced.matches)
            requestAnimationFrame(() => {
              actor.mixer.update(0);
              drawSoon();
            });
        });
        button.addEventListener("click", () => action(actor, true));
      }
      size();
      scene.updateMatrixWorld(true);
      renderer.render(scene, camera);
      models.forEach(targetPosition);
      ready = true;
      hero.dataset.castReady = "true";
      if ("ResizeObserver" in window) new ResizeObserver(size).observe(stage);
      else window.addEventListener("resize", size);
      function watchDisplayDensity() {
        const display = matchMedia(
          "(resolution: " + window.devicePixelRatio + "dppx)",
        );
        display.addEventListener(
          "change",
          () => {
            size();
            watchDisplayDensity();
          },
          { once: true },
        );
      }
      watchDisplayDensity();
      canvas.addEventListener("pointermove", (e) => {
        if (e.pointerType !== "touch") hover(pointerActor(e));
      });
      canvas.addEventListener("pointerleave", () => hover(null));
      canvas.addEventListener("click", (e) => {
        const actor = pointerActor(e);
        if (actor) action(actor, true);
      });
      canvas.addEventListener("webglcontextlost", () => {
        lost = true;
        delete hero.dataset.castReady;
        targets.replaceChildren();
        stop();
      });
      refresh();
    } catch {
      lost = true;
      targets.replaceChildren();
      if (renderer) renderer.dispose();
      delete hero.dataset.castReady;
    }
  }
  function refresh() {
    if (!visible || document.hidden || survival.dataset.active === "false") {
      stop();
      return;
    }
    if (!ready) {
      load();
      return;
    }
    drawSoon();
  }
  document.addEventListener("visibilitychange", refresh);
  reduced.addEventListener("change", refresh);
  new MutationObserver(refresh).observe(survival, {
    attributes: true,
    attributeFilter: ["data-active"],
  });
  new MutationObserver(() => {
    previous = 0;
    refresh();
  }).observe(hero, {
    attributes: true,
    attributeFilter: ["data-motion-paused"],
  });
  if ("IntersectionObserver" in window) {
    new IntersectionObserver(([entry]) => {
      visible = entry.isIntersecting;
      refresh();
    }).observe(hero);
  } else refresh();
})();
