import test from "node:test";
import assert from "node:assert/strict";
import "./source.mjs";
import type { CanvasNode } from "../src/core/types.ts";
import { DEFAULT_MATERIAL, MATERIALS, materialInput, materialPrompt, materialSettings, materialSource, syncMaterialInputs } from "../src/core/material.ts";
import { applySurface, materialSample } from "../src/core/materialPixels.ts";
import { materialMask } from "../src/core/materialRender.ts";
import { buildRecipeFile, decodeConfiguration, parseRecipeJson, validGraph } from "../src/core/recipe.ts";
import { syncEditInputs } from "../src/core/editInputs.ts";
import { collectMixCandidates } from "../src/core/mixEngine.ts";
import { connection } from "../src/features/exploration/graph.ts";

const { collectUpstreamNodes, sourceImage } = await import("../src/store/graphHelpers.ts");
const { collectExploreInputs } = await import("../src/store/explorationPipeline.ts");
const { materialQuote } = await import("../src/store/materialActions.ts");

const node = (id: number, kind: CanvasNode["kind"], params: Partial<CanvasNode> = {}): CanvasNode =>
  ({id, kind, x:id * 400, y:0, width:380, ...params});
const asset = node(1,"asset",{image:"secret-original", name:"private-product"});
const settings = { ...DEFAULT_MATERIAL, preset:"gold" as const, strength:72, subjectOnly:true };
const draft = node(2,"material",{materialSettings:settings});
const result = {...draft, image:"secret-result", materialResult:{
  stamp:materialInput(draft,asset)!.stamp, method:"local" as const, warning:"private-message"
}};
const gen = node(3,"generate",{mode:"visual",note:"保持轮廓"});
const edit = node(4,"edit");
const mix = node(5,"mix");
const other = node(6,"asset",{image:"unrelated"});
const nodes = [asset,result,gen,edit,mix,other];
const wires = [{from:1,to:2},{from:2,to:3},{from:2,to:4},{from:2,to:5}];

test("材质转换 · 六种纹理可复现，保留透明度、未选区域和原图", () => {
  const input = new Uint8ClampedArray([10,80,110,0, 195,190,160,128, 90,120,170,255]);
  const original = input.slice();
  const results = new Set<string>();
  const mask = new Uint8ClampedArray([0,0,0,255,0,0,0,255,0,0,0,0]);
  for (const {id:preset} of MATERIALS) {
    const config = {...settings,preset};
    const output = applySurface(input,3,1,config,mask);
    assert.deepEqual(output.slice(0,4),input.slice(0,4));
    assert.deepEqual(output.slice(7),input.slice(7));
    assert.deepEqual(output,applySurface(input,3,1,config,mask));
    assert.deepEqual(applySurface(input,3,1,{...config,strength:0}),input);
    assert.equal(materialSample(preset,32,true)[3],0);
    results.add(output.join());
  }
  assert.equal(results.size,6);
  assert.deepEqual(input,original);
  const neutral = applySurface(new Uint8ClampedArray([100,100,100,255]),1,1,{...settings,keepColor:true});
  assert.equal(neutral[0],neutral[2]);
  assert.equal(materialSettings({...settings,strength:200}).strength,100);
});

test("材质转换 · 浅色背景上的浅色主体可分离，纯色空图不会冒充有效选区",()=>{
  const data = new Uint8ClampedArray(100*100*4).fill(255);
  assert.throws(()=>materialMask(data,100,100));
  for(let y=26;y<74;y++) for(let x=26;x<74;x++) {
    const k=(y*100+x)*4;
    data.fill(237,k,k+3);
  }
  const mask=materialMask(data,100,100);
  assert.equal(mask[5050],255);
  assert.equal(mask[1010],0);
  assert.equal(mask[9999],0);
});

test("材质转换 · 一次只接受一张图，方向按标签绑定，拒绝错接、重复来源及回路",()=>{
  assert.equal(materialSource(nodes,wires,2),asset);
  assert.equal(materialSource(nodes,[...wires,{from:6,to:2}],2),undefined);
  assert.equal(connection(nodes,wires,6,2).replace,wires[0]);
  assert.ok(connection(nodes,wires,3,2).error);
  assert.ok(connection(nodes,[],1,2,"material").error);
  assert.equal(validGraph(nodes,[...wires,{from:6,to:2}],true),false);
  const source = {...gen, directions:["B","A"].map(label=>({label,version:1,artwork:{image:label}}))} as CanvasNode;
  const selected={...draft,upstreamDirectionLabel:"A"};
  assert.equal(materialInput(selected,source)?.image,"A");
  assert.equal(materialInput(selected,{...source,directions:source.directions!.slice(0,1)}),undefined);
  assert.equal(materialInput(draft,{...asset,disabled:true}),undefined);
  assert.equal(materialInput(draft,{...asset,stale:true}),undefined);
  assert.equal(materialInput(draft,{...asset,status:"running"}),undefined);
});

test("材质转换 · 探索、编辑、混搭只取应用后的像素，换图或调参后阻断旧结果",()=>{
  const upstream=collectUpstreamNodes(nodes,wires,3);
  assert.deepEqual(upstream.map(n=>n.id),[2]);
  assert.equal(sourceImage(upstream),result.image);
  const plan=collectExploreInputs(nodes,wires,gen,new Set<number>());
  assert.ok(plan.ok);
  assert.equal(plan.data.main?.image,result.image);
  assert.doesNotMatch(JSON.stringify(plan.data),/secret-original|unrelated/);
  const synced=syncEditInputs(nodes,wires);
  assert.equal(synced[3]?.artwork?.image,result.image);
  assert.equal(synced[3]?.artwork?.mode,"visual");
  assert.equal(synced[3]?.artwork?.title,"");
  assert.equal(collectMixCandidates(nodes,wires,5)[0]?.image,result.image);
  assert.equal(collectExploreInputs([asset,draft,gen],wires,gen,new Set<number>()).ok,false);
  for(const patch of [
      {...asset,image:"new-input"},
      {...result,materialSettings:{...settings,keepColor:true}},
    ]) {
    const stale=syncMaterialInputs(synced.map(n=>n.id===patch.id?patch:n),wires);
    assert.ok(stale[1]?.stale && stale[2]?.stale);
    assert.equal(collectExploreInputs(stale,wires,gen,new Set<number>()).ok,false);
    assert.equal(sourceImage(collectUpstreamNodes(stale,wires,3)),undefined);
    assert.equal(collectMixCandidates(stale,wires,5).length,0);
    assert.equal(syncEditInputs(stale,wires)[3]?.stale,true);
  }
  const detached=syncMaterialInputs(nodes,wires.slice(1));
  assert.equal(detached[1]?.stale,true);
  assert.equal(syncMaterialInputs(detached,wires)[1]?.stale,false);
  assert.equal(asset.image,"secret-original");
});

test("材质转换 · 配方仅保留合法设置与拓扑，不包含原图、结果、文件名或提示",()=>{
  const sourceStamp=materialInput(draft,asset)!.sourceStamp;
  const manual={...result,materialSelection:{sourceStamp,image:"secret-brush-mask"}};
  assert.equal(materialInput(manual,asset)?.mask,"secret-brush-mask");
  assert.notEqual(materialInput(manual,asset)?.stamp,result.materialResult.stamp);
  assert.equal(materialInput(manual,other)?.mask,undefined);
  const recipe=buildRecipeFile("demo",[asset,manual,gen,edit,mix,other],wires);
  const text=JSON.stringify(recipe);
  assert.doesNotMatch(text,/private|secret|unrelated|materialResult|stamp/);
  assert.deepEqual(decodeConfiguration(parseRecipeJson(text).nodes[1]!).materialSettings,settings);
  const bad=structuredClone(recipe);
  bad.nodes[1]!.finish=88;
  assert.throws(()=>parseRecipeJson(JSON.stringify(bad)));
});

test("材质转换 · AI 报价绑定本次素材、材质和价格",()=>{
  const config = {
    enabled:true, provider:"custom" as const, model:"",imageModel:"",apiKey:"",rememberKey:false,baseUrl:"",
    platform:{quality:"balanced" as const,maxTask:20,routes:{edit:{provider:"demo",model:"edit-test",version:"v1",units:5}}}
  };
  const stamp=result.materialResult.stamp;
  const first=materialQuote(config,stamp);
  assert.equal(first.cost,5);
  assert.ok(first.token);
  assert.notEqual(first.token,materialQuote(config,materialInput({...draft,materialSettings:DEFAULT_MATERIAL},asset)!.stamp).token);
  config.platform.routes.edit.units=8;
  assert.notEqual(first.token,materialQuote(config,stamp).token);
  assert.ok(materialQuote({...config,enabled:false},stamp).error);
  assert.match(materialPrompt({...settings,keepColor:true}),/main foreground object.*brushed metal.*Retain.*72\/100/);
});
