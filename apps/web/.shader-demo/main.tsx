import { createRoot } from "react-dom/client";
import { ModShader } from "../src/claudeMods/shader/ModShader";
import sky from "../src/claudeMods/shader/fixtures/sky.shader.json";
import beam from "../src/claudeMods/shader/fixtures/beam.shader.json";
import stars from "../src/claudeMods/shader/fixtures/stars.shader.json";
import trail from "../src/claudeMods/shader/fixtures/trail.shader.json";

localStorage.clear();
const SVG = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 16 10"><rect width="16" height="10" fill="#203050"/></svg>';
const scenes = new URLSearchParams(location.search).get("only")?.split(",") ?? ["sky", "beam", "stars", "trail"];
const all = { sky, beam, stars, trail };
createRoot(document.getElementById("root")!).render(
  <>
    {scenes.map((name) => {
      const s = all[name as keyof typeof all];
      return (
        <div className="tile" key={name} id={name}>
          <span className="label">{name}</span>
          <ModShader ir={s.ir} values={s.values} svg={{ source: SVG, alt: name }} />
        </div>
      );
    })}
  </>,
);
