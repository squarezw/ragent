"use client";
import { useEffect, useRef, useState } from "react";
import { useTranslations } from "next-intl";
import * as THREE from "three";
import { OrbitControls } from "three/examples/jsm/controls/OrbitControls.js";
import { OBJLoader } from "three/examples/jsm/loaders/OBJLoader.js";
import { MTLLoader } from "three/examples/jsm/loaders/MTLLoader.js";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";
import { workspaceUrl } from "@/lib/workspaceBrowser";

export default function ModelPreview({url}) {
  const host = useRef(null);
  const t = useTranslations("chat");
  const [status, setStatus] = useState("loading");
  useEffect(() => {
    const el = host.current;
    const abort = new AbortController();
    const scene = new THREE.Scene();
    let renderer, controls, observer;
    function draw() { renderer.render(scene, camera); }
    const camera = new THREE.PerspectiveCamera(40, 1, 0.001, 1000);
    async function fetchFile(source) {
      let response = await fetch(workspaceUrl("/api/chat/preview-model?url=" + encodeURIComponent(source)), {signal: abort.signal});
      if (response.status === 403) {
        response = await fetch(source, {signal: abort.signal, credentials: "omit", referrerPolicy: "no-referrer"});
      }
      if (!response.ok) throw new Error("Model file unavailable");
      return response;
    }
    async function load() {
      const manager = new THREE.LoadingManager();
      // Standalone GLB may contain embedded textures. Block external asset requests.
      manager.setURLModifier(path => {
        if (/^(blob:|data:)/.test(path)) return path;
        throw new Error("External texture unavailable");
      });
      const file = await fetchFile(url);
      let model;
      if (/\.obj$/i.test(new URL(url).pathname)) {
        const source = await file.text();
        const loader = new OBJLoader(manager);
        const mtl = /^mtllib[ \t]+([^\r\n]+\.mtl)[ \t]*$/im.exec(source)?.[1]?.trim();
        if (mtl && !/[/:\\]/.test(mtl)) {
          try {
            const materials = await (await fetchFile(new URL(encodeURIComponent(mtl), url).href)).text();
            // Use MTL colors; this endpoint serves model files without sidecar textures.
            loader.setMaterials(new MTLLoader(manager).parse(materials.replace(/^\s*(?:map_\S+|bump|norm)\s+.*$/gim, ""), ""));
          } catch { /* OBJ without a material library uses default shading. */ }
        }
        model = loader.parse(source);
      } else {
        model = (await new GLTFLoader(manager).parseAsync(await file.arrayBuffer(), "")).scene;
      }
      scene.add(model);
      if (abort.signal.aborted) { disposeModel(); return; }
      const box = new THREE.Box3().setFromObject(model);
      const sphere = box.getBoundingSphere(new THREE.Sphere());
      if (!(sphere.radius > 0 && Number.isFinite(sphere.radius))) throw new Error("Empty model");
      model.position.sub(sphere.center);
      renderer = new THREE.WebGLRenderer({antialias:true});
      renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
      renderer.setClearColor(0xe9edf1);
      el.appendChild(renderer.domElement);
      scene.add(new THREE.HemisphereLight(0xffffff, 0x8693a5, 2));
      const light = new THREE.DirectionalLight(0xffffff, 2);
      light.position.set(3,5,4);
      scene.add(light);
      camera.near = sphere.radius / 1000;
      camera.far = sphere.radius * 200;
      const aspect = el.clientWidth / Math.max(1,el.clientHeight);
      camera.position.set(1,0.8,1).normalize().multiplyScalar(3.5*sphere.radius/Math.min(1,aspect || 1));
      controls = new OrbitControls(camera, renderer.domElement);
      controls.addEventListener("change", draw);
      controls.update();
      function resize() {
        camera.aspect = el.clientWidth / Math.max(1,el.clientHeight);
        camera.updateProjectionMatrix();
        renderer.setSize(el.clientWidth, el.clientHeight);
        draw();
      }
      observer = new ResizeObserver(resize);
      observer.observe(el);
      resize();
      setStatus("ready");
    }
    function disposeModel() {
      scene.traverse(obj => {
        obj.geometry?.dispose();
        for (const mat of [].concat(obj.material || [])) {
          for (const val of Object.values(mat)) if (val?.isTexture) val.dispose();
          mat.dispose();
        }
      });
    }
    setStatus("loading");
    load().catch(() => { if (!abort.signal.aborted) setStatus("error"); });
    return () => {
      abort.abort();
      observer?.disconnect();
      controls?.dispose();
      disposeModel();
      renderer?.domElement.remove();
      renderer?.dispose();
    };
  }, [url]);
  return <><div ref={host} className="absolute inset-0" />{status !== "ready" && <p role="status" className="absolute inset-0 grid place-items-center p-4 text-sm">{t(status === "error" ? "modelLoadFailed" : "modelLoading")}</p>}</>;
}
