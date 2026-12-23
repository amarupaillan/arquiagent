import { planSolids } from "@arquiagent/scene-core";
import * as THREE from "three";
import { describe, expect, it, vi } from "vitest";

import { Paints, placedCopy, Stock } from "../src/stock.ts";
import { chairPlan } from "./fixture.ts";

const bounds = { min: [-0.25, 0, -0.25], max: [0.25, 1, 0.25] } as const;
const models = new Map([["chair", { url: "/chair.glb", bounds }]]);
const plan = chairPlan();
const { solids } = planSolids(plan);
const chair = (): THREE.Group => {
  const group = new THREE.Group();
  const mesh = new THREE.Mesh(new THREE.BoxGeometry(0.5, 1, 0.5), new THREE.MeshStandardMaterial());
  mesh.position.y = 0.5;
  return group.add(mesh);
};
const soon = (): Promise<void> => new Promise((done) => setTimeout(done));

describe("the 3D files of the library", () => {
  it("asks once for a file that is needed, and stands it when it comes", async () => {
    const load = vi.fn(async () => chair());
    const arrived = vi.fn();
    const stock = new Stock(arrived, load);
    expect(stock.stand(plan, solids)).toEqual([]);
    expect(load).not.toHaveBeenCalled();

    expect(stock.use(models)).toBe(true);
    expect(stock.use(models)).toBe(false);
    expect(stock.stand(plan, solids)).toEqual([]);
    expect(stock.stand(plan, solids)).toEqual([]);
    await soon();
    expect(load).toHaveBeenCalledTimes(1);
    expect(arrived).toHaveBeenCalledTimes(1);
    expect(stock.stand(plan, solids)).toMatchObject([{ entity: "c1", url: "/chair.glb" }]);
  });

  it("a file that cannot be opened leaves the drawn piece, and is not asked for again", async () => {
    const load = vi.fn(async () => Promise.reject(new Error("damaged")));
    const arrived = vi.fn();
    const stock = new Stock(arrived, load);
    stock.use(models);
    stock.stand(plan, solids);
    await soon();
    expect(stock.stand(plan, solids)).toEqual([]);
    expect(load).toHaveBeenCalledTimes(1);
    expect(arrived).not.toHaveBeenCalled();
  });

  it("says when all that the plan needs is here, and whether something is missing", async () => {
    let bring = undefined as unknown as (file: THREE.Group) => void;
    const slow = new Stock(vi.fn(), () => new Promise((done) => (bring = done)));
    slow.use(models);
    slow.stand(plan, solids);
    let whole: boolean | undefined;
    void slow.settled().then((is) => (whole = is));
    await soon();
    expect(whole).toBeUndefined();
    bring(chair());
    await soon();
    expect(whole).toBe(true);

    const broken = new Stock(vi.fn(), async () => Promise.reject(new Error("damaged")));
    broken.use(models);
    broken.stand(plan, solids);
    expect(await broken.settled()).toBe(false);
    // The piece that was missing is no longer in the plan.
    broken.stand({ equipment: {} }, []);
    expect(await broken.settled()).toBe(true);
  });

  it("one that comes after closing is thrown away", async () => {
    const file = chair();
    const freed = vi.spyOn((file.children[0] as THREE.Mesh).geometry, "dispose");
    const arrived = vi.fn();
    const stock = new Stock(arrived, async () => file);
    stock.use(models);
    stock.stand(plan, solids);
    stock.dispose();
    await soon();
    expect(freed).toHaveBeenCalled();
    expect(arrived).not.toHaveBeenCalled();
  });

  it("the copy takes the size and the place of the piece, wherever the file had its own", async () => {
    const file = chair();
    file.position.set(0, 0, 0);
    const stock = new Stock(vi.fn(), async () => file);
    stock.use(models);
    stock.stand(plan, solids);
    await soon();
    const [standing] = stock.stand(plan, solids);
    const paint = new THREE.MeshBasicMaterial();
    const box = new THREE.Box3().setFromObject(placedCopy(standing!, paint));
    const size = box.getSize(new THREE.Vector3());
    // 600 wide and 400 deep, turned a quarter: it goes 400 along x.
    expect(size.x).toBeCloseTo(0.4, 5);
    expect(size.y).toBeCloseTo(0.9, 5);
    expect(size.z).toBeCloseTo(0.6, 5);
    expect(box.getCenter(new THREE.Vector3()).x).toBeCloseTo(2, 5);
    expect(box.min.y).toBeCloseTo(0, 5);
    // The file keeps its own finish for the next piece.
    expect((file.children[0] as THREE.Mesh).material).not.toBe(paint);
  });
});

describe("the finish of a whole piece with a file of its own", () => {
  const paints = new Paints(() => new THREE.MeshStandardMaterial({ map: new THREE.Texture() }));
  const scene = { materials: { c1: { material: "cobre" }, "c2/top": { material: "cobre" } } };

  it("is its colour and its shine, without the drawing", () => {
    const copper = paints.of(scene, "c1");
    expect(copper.map).toBeNull();
    expect(copper.metalness).toBeGreaterThan(0.8);
    expect(paints.of(scene, "c1")).toBe(copper);
    expect(paints.of(scene, "c2")).toBeUndefined();
  });

  it("paints the body and leaves the glass, and does not touch the file", () => {
    const file = chair();
    const glass = new THREE.MeshStandardMaterial({ transparent: true, opacity: 0.3 });
    file.add(new THREE.Mesh(new THREE.BoxGeometry(1, 1, 1), glass));
    const own = (file.children[0] as THREE.Mesh).material;
    const copper = paints.of(scene, "c1");
    const matrix = new THREE.Matrix4().toArray();
    const copy = placedCopy({ entity: "c1", url: "/x", bounds, file, matrix }, copper, true);
    const used = copy.children.map((mesh: THREE.Mesh) => mesh.material);
    expect(used).toEqual([copper, glass]);
    expect((file.children[0] as THREE.Mesh).material).toBe(own);
  });
});
