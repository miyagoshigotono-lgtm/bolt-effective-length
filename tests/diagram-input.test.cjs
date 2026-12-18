const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { JSDOM, VirtualConsole } = require("jsdom");
const root = path.resolve(__dirname, "..");
const workspaceKey = "bolt-effective-length.workspace.v1";

function setup(t, workspace = null, width = 1280, visualViewport = null, blockRecovery = false) {
  const errors = [],
    virtualConsole = new VirtualConsole();
  virtualConsole.on("jsdomError", (error) => errors.push(error.message));
  // 実ブラウザへの接続は行わず、DOM上でアプリのイベントと保存処理を検証する。
  const dom = new JSDOM(
    fs.readFileSync(path.join(root, "bolt.html"), "utf8"),
    {
      url: "https://isolated-dom.test/",
      runScripts: "outside-only",
      virtualConsole,
    },
  );
  const w = dom.window,
    doc = w.document;
  w.innerWidth = width;
  w.innerHeight = 850;
  if (visualViewport) w.visualViewport = visualViewport(w);
  Object.defineProperty(w.SVGElement.prototype, "viewBox", {
    get() {
      const parts = (this.getAttribute("viewBox") || "0 0 1000 650")
        .split(/\s+/)
        .map(Number);
      return { baseVal: { width: parts[2], height: parts[3] } };
    },
  });
  Object.defineProperty(doc.getElementById("drawing-viewport"), "clientWidth", {
    get: () => width - 40,
  });
  w.HTMLDialogElement.prototype.showModal = function () {
    this.setAttribute("open", "");
  };
  w.HTMLDialogElement.prototype.close = function () {
    this.removeAttribute("open");
  };
  w.Element.prototype.scrollIntoView = function () {};
  w.scrollTo = (x, y) => {
    w.scrollX = x;
    w.scrollY = y;
  };
  let printed = 0;
  w.print = () => {
    printed++;
    w.dispatchEvent(new w.Event("beforeprint"));
    w.dispatchEvent(new w.Event("afterprint"));
  };
  const downloads = [];
  w.Blob = Blob;
  w.URL.createObjectURL = (blob) => {
    downloads.push(blob);
    return "blob:isolated";
  };
  w.URL.revokeObjectURL = () => {};
  w.HTMLAnchorElement.prototype.click = function () {};
  if (workspace)
    w.localStorage.setItem(workspaceKey, JSON.stringify(workspace));
  if (blockRecovery) {
    const originalSet = w.Storage.prototype.setItem;
    w.Storage.prototype.setItem = function (key, value) {
      if (key.startsWith(workspaceKey+".recovery.")) throw new Error("退避できません");
      return originalSet.call(this,key,value);
    };
  }
  for (const file of [
    "js/defaults.js",
    "js/calculator.js",
    "js/drawing.js",
    "js/app.js",
  ])
    w.eval(fs.readFileSync(path.join(root, file), "utf8"));
  t.after(() => {
    assert.deepEqual(errors, []);
    w.close();
  });
  const get = (selector) => {
    const el = doc.querySelector(selector);
    assert.ok(el, selector);
    return el;
  };
  const click = (selector) =>
    get(selector).dispatchEvent(new w.MouseEvent("click", { bubbles: true }));
  const input = (selector, value) => {
    const el = get(selector);
    el.value = value;
    el.dispatchEvent(new w.Event("input", { bubbles: true }));
  };
  const change = (selector, value) => {
    const el = get(selector);
    el.value = value;
    el.dispatchEvent(new w.Event("change", { bubbles: true }));
  };
  const type = (value = "double") => {
    const el = get(`[name=boltType][value=${value}]`);
    el.checked = true;
    el.dispatchEvent(new w.Event("change", { bubbles: true }));
  };
  const mode = (value) => {
    const el = get(`[name=mode][value=${value}]`);
    el.checked = true;
    el.dispatchEvent(new w.Event("change", { bubbles: true }));
  };
  return {
    w,
    doc,
    get,
    click,
    input,
    change,
    type,
    mode,
    downloads,
    printed: () => printed,
    result: () => w.BoltApp.getResult(),
    model: () => w.BoltApp.getModel(),
    open: (key) => click(`#drawing [data-edit="${key}"]`),
    save(name = null, asNew = false) {
      click(asNew ? "#save-as" : "#save");
      if (name !== null) input("#save-name", name);
      get("#save-name-form").dispatchEvent(new w.Event("submit", { bubbles:true, cancelable:true }));
    },
  };
}

test("最初から入力図を表示し、詳細・保存メモ・添付資料の欄を画面から外す", (t) => {
  const a = setup(t);
  assert.equal(
    [...a.doc.querySelectorAll("#input-pane input[type=text], #input-pane select")]
      .filter(el=>!el.closest('[hidden]')).length,
    0,
  );
  assert.equal(a.get("#dimension-details").open, false);
  assert.equal(a.get("#file-details").open, false);
  assert.equal(a.get(".settings-section").hidden, true);
  assert.equal(a.get(".references").hidden, true);
  for (const key of ["beamWidth","beamHeight","boltDepth","recessWidth","rightProjection"])
    assert.ok(a.get(`#drawing button[data-edit="${key}"]`));
  assert.equal(a.get("#drawing svg").dataset.preview, "true");
  assert.equal(a.get("#drawing svg").dataset.selected, "");
  assert.equal(a.get("#download-svg").disabled, true);
  a.open("column");
  assert.equal(a.get("#diagram-value").value, "105");
  a.input("#diagram-value", "120");
  a.click("#close-diagram");
  a.mode("direct");
  assert.equal(a.model().effective, "292");
  a.type();
  assert.equal(a.result().effective, 292);
});

test("パターンタブの開閉だけでは入力・計算・保存を変えず、3種類を選べる", (t) => {
  const a = setup(t);
  a.type();
  const before = JSON.stringify(a.model());
  const workspace = a.w.localStorage.getItem(workspaceKey);
  a.open("clearance");
  a.click("#joint-tab-pattern");
  assert.equal(a.get("#joint-input-panel").hidden, true);
  assert.equal(a.get("#joint-pattern-panel").hidden, false);
  assert.equal(a.get("#joint-tab-pattern").getAttribute("aria-selected"), "true");
  assert.equal(a.get("#diagram-editor").hidden, true);
  assert.deepEqual([...a.get("#joint-pattern-list").querySelectorAll("button")].map(el=>el.dataset.pattern),["standard","outside","offset"]);
  assert.equal(a.get("#joint-pattern-list").querySelectorAll("input,select").length, 0);
  assert.equal(a.get("#drawing svg").dataset.effective, "277");
  assert.equal(a.get("#catalog").children.length, 18);
  assert.equal(JSON.stringify(a.model()), before);
  assert.equal(a.w.localStorage.getItem(workspaceKey), workspace);
  a.get("#joint-tab-pattern").dispatchEvent(new a.w.KeyboardEvent("keydown", { key:"ArrowRight", bubbles:true }));
  assert.equal(a.get("#joint-input-panel").hidden, false);
  assert.equal(a.get("#joint-pattern-panel").hidden, true);
  assert.equal(a.doc.activeElement, a.get("#joint-tab-input"));
});

test('左右反転は計算と候補を変えず、図入力・保存復元・取り消し・印刷へ引き継ぐ',t=>{
  const a=setup(t);a.type('single');
  const original=a.result(),geometry=JSON.stringify(original.geometry);
  a.click('#mirror-drawing');
  assert.equal(a.model().mirrored,true);assert.equal(a.get('#mirror-drawing').getAttribute('aria-pressed'),'true');
  assert.equal(a.get('#drawing svg').dataset.mirrored,'true');
  assert.equal(a.get('#print-drawing svg').dataset.mirrored,'true');
  assert.equal(JSON.stringify(a.result().geometry),geometry);
  assert.equal(a.result().selected,original.selected);
  assert.ok(a.get('#drawing [data-readable-text]').getAttribute('transform').includes('scale(-1 1)'));
  a.open('column');a.input('#diagram-value','120');
  assert.equal(a.result().effective,292);assert.equal(a.model().mirrored,true);
  a.click('#close-diagram');a.save('反転確認');
  const restored=setup(t,JSON.parse(a.w.localStorage.getItem(workspaceKey)));
  assert.equal(restored.model().mirrored,true);assert.equal(restored.result().effective,292);
  restored.click('#mirror-drawing');assert.equal(restored.model().mirrored,false);
  restored.click('#undo');assert.equal(restored.model().mirrored,true);
  restored.change('#direction','vertical');
  assert.ok(restored.get('#drawing [data-readable-text]').getAttribute('transform').includes('scale(1 -1)'));
  restored.click('#mirror-drawing');assert.equal(restored.get('#drawing svg').dataset.mirrored,'false');
});

test('穴を逃がすパターンの2入力と図編集が計算・保存・印刷・反転へ追従する',async t=>{
  const a=setup(t);a.type('double');a.click('#joint-tab-pattern');a.click('[data-pattern="offset"]');
  assert.equal(a.model().mode,'offset');assert.equal(a.model().centerDistance,'');assert.equal(a.model().boxOffset,'');
  assert.equal(a.get('#offset-fields').hidden,false);assert.equal(a.get('#standard-input-method').hidden,true);
  assert.equal(a.get('#drawing svg').dataset.preview,'true');
  assert.ok(a.doc.querySelector('[data-row="offset-column"]'));
  assert.equal(a.doc.querySelector('#drawing [data-row="bolt"]'),null);
  assert.equal(a.doc.querySelector('#drawing [data-edit="leftSeat"]'),null);
  a.input('#centerDistance','200');assert.equal(a.result().ok,false);
  a.input('#boxOffset','100');assert.equal(a.result().effective,377);assert.equal(a.result().selected,420);
  a.open('boxOffset');a.input('#diagram-value','101');assert.equal(a.result().effective,378);
  a.click('#mirror-drawing');assert.equal(a.get('#drawing svg').dataset.mirrored,'true');
  assert.equal(a.get('#print-drawing svg').dataset.effective,'378');assert.equal(a.get('#print-drawing svg').dataset.mirrored,'true');
  a.save('穴逃がし検証');const restored=setup(t,JSON.parse(a.w.localStorage.getItem(workspaceKey)));
  assert.equal(restored.model().boxOffset,'101');assert.equal(restored.model().mirrored,true);assert.equal(restored.result().effective,378);
  restored.click('#download-svg');assert.match(await restored.downloads.at(-1).text(),/data-offset-center/);
  restored.input('#boxOffset','');assert.equal(restored.result().ok,false);assert.equal(restored.get('#drawing svg').dataset.preview,'true');
  assert.equal(restored.doc.querySelector('#drawing [data-row="bolt"]'),null);
  restored.click('#joint-tab-pattern');restored.click('[data-pattern="standard"]');
  assert.equal(restored.model().mode,'direct');assert.equal(restored.get('#offset-fields').hidden,true);
  restored.click('#joint-tab-pattern');restored.click('[data-pattern="outside"]');
  assert.equal(restored.model().mode,'outside');assert.equal(restored.get('[data-pattern="outside"]').getAttribute('aria-pressed'),'true');
  assert.equal(restored.get('[data-pattern="offset"]').getAttribute('aria-pressed'),'false');
});

test("外ツラを選ぶと成2欄を空欄で開き、座彫りを固定してタテ・ヨコで同じ有効長を出す", (t) => {
  const a=setup(t);
  a.type('single');
  a.click('#joint-tab-pattern');a.click('[data-pattern="outside"]');
  assert.equal(a.get('#joint-input-panel').hidden,false);
  assert.equal(a.get('#outside-fields').hidden,false);
  assert.equal(a.get('#standard-input-method').hidden,true);
  assert.equal(a.model().member1Height,'');assert.equal(a.model().member2Height,'');
  assert.equal(a.model().direction,'vertical');
  assert.equal(a.get('#drawing svg').dataset.preview,'true');
  assert.equal(a.doc.querySelector('#drawing [data-row="bolt"]'),null);
  assert.equal(a.doc.querySelector('#drawing [data-edit="leftSeat"]'),null);
  a.input('#member1Height','180');a.input('#member2Height','210');
  assert.equal(a.result().effective,334);assert.equal(a.result().selected,360);
  assert.equal(a.get('#drawing svg').dataset.effective,'334');
  a.open('member2Height');a.input('#diagram-value','211');
  step(a,'diagram-value',1);
  assert.equal(a.model().member2Height,'212');assert.equal(a.get('#member2Height').value,'212');
  assert.equal(a.result().effective,336);a.click('#close-diagram');
  a.change('#direction','horizontal');assert.equal(a.result().effective,336);
  a.click('#undo');assert.equal(a.model().direction,'vertical');
  a.click('#redo');assert.equal(a.model().direction,'horizontal');
  a.input('#member1Height','28.1');
  assert.equal(a.get('[data-input="member1Height"][data-step="-1"]').disabled,true);
  a.input('#member1Height','28');
  assert.equal(a.result().ok,false);assert.equal(a.get('#member1Height').getAttribute('aria-invalid'),'true');
  assert.equal(a.get('#drawing svg').dataset.preview,'true');
  assert.match(a.get('#drawing svg').textContent,/部材1 成 未確定/);
});

test("外ツラの成・向き・結果を保存・読込・自動復元・印刷・SVGに引き継ぐ",async(t)=>{
  const a=setup(t);a.type('double');
  a.click('#joint-tab-pattern');a.click('[data-pattern="outside"]');
  a.input('#member1Height','180');a.input('#member2Height','210');
  const b=setup(t,JSON.parse(a.w.localStorage.getItem(workspaceKey)));
  assert.equal(b.model().mode,'outside');assert.equal(b.result().effective,334);
  assert.equal(b.get('#outside-fields').hidden,false);
  assert.equal(b.get('#drawing svg').dataset.selected,'375');
  a.save('パターン確認');
  a.click('#export');const doc=JSON.parse(await a.downloads.at(-1).text());
  assert.equal(doc.model.mode,'outside');assert.equal(doc.model.member2Height,'210');assert.equal(doc.result.effective,334);
  a.click('#download-svg');const svg=await a.downloads.at(-1).text();
  assert.ok(svg.includes('data-effective="334"'));assert.ok(!svg.includes('data-edit='));
  assert.ok(a.get('#print-drawing').innerHTML.includes('data-selected="375"'));
  assert.match(a.get('#print-conditions').textContent,/部材1の成 180 \/ 部材2の成 210 mm/);
  assert.ok(!a.get('#print-conditions').textContent.includes('ボックス穴'));
  a.click('#joint-tab-pattern');a.click('[data-pattern="standard"]');
  assert.equal(a.model().mode,'joint');assert.equal(a.get('#outside-fields').hidden,true);
  assert.equal(a.doc.querySelector('#drawing [data-row="member-1"]'),null);
  a.click('#open-saved');a.click('#saved-list button[title="開く"]');
  assert.equal(a.model().mode,'outside');assert.equal(a.model().member1Height,'180');assert.equal(a.result().selected,375);
});

test("外ツラでは使わない通常寸法の空欄を要求せず、未入力で通常へ戻った図も切り替わる",t=>{
  const a=setup(t);a.type('single');
  for(const key of ['column','clearance','beamWidth','beamHeight','boltDepth'])a.input('#'+key,'');
  a.click('#joint-tab-pattern');a.click('[data-pattern="outside"]');
  a.input('#member1Height','180');a.input('#member2Height','210');
  assert.equal(a.result().ok,true);assert.equal(a.result().effective,334);
  a.click('#joint-tab-pattern');a.click('[data-pattern="standard"]');
  assert.equal(a.result().ok,false);assert.equal(a.get('#drawing svg').dataset.preview,'true');
  assert.equal(a.doc.querySelector('#drawing [data-row="member-1"]'),null);
  assert.match(a.get('#drawing svg').textContent,/平面・ボルト軸/);
});

test("図の柱と穴位置を直接変更すると計算・保存・寸法の詳細が一致", (t) => {
  const a = setup(t);
  a.type();
  a.open("column");
  a.input("#diagram-value", "120");
  a.click("#close-diagram");
  assert.equal(a.result().effective, 292);
  assert.equal(a.get("#column").value, "120");
  a.open("clearance");
  a.input("#diagram-value", "250");
  a.click("#close-diagram");
  assert.equal(a.result().effective, 342);
  assert.equal(a.get("#drawing svg").dataset.effective, "342");
  assert.equal(
    JSON.parse(a.w.localStorage.getItem(workspaceKey)).current.model.clearance,
    "250",
  );
  assert.ok(a.get("#dimension-summary").textContent.includes("ボルト深さ 52"));
});

test("自動選定では連続入力ごとに図・結果・カタログが同じ有効長とボルト長へ更新される",t=>{
  for(const outside of [false,true]) {
    const a=setup(t);a.type('single');
    if(outside) {
      a.click('#joint-tab-pattern');a.click('[data-pattern="outside"]');
      a.input('#member1Height','120');a.input('#member2Height','150');
    }
    const key=outside?'member2Height':'clearance';
    a.open(key);
    for(const value of ['150','151','171','180','205']) {
      a.input('#diagram-value',value);
      const r=a.result(),svg=a.get('#drawing svg');
      assert.equal(r.ok,true);assert.equal(a.model().candidate,'auto');
      assert.equal(svg.dataset.effective,String(r.effective));assert.equal(svg.dataset.selected,String(r.selected));
      assert.equal(a.get('#result-selected').textContent,String(r.selected));
      assert.equal(a.get('#catalog .selected').dataset.length,String(r.selected));
      assert.match(svg.textContent,new RegExp(`有効長 E ${r.effective}`));
      assert.match(svg.textContent,new RegExp(`ボルト L ${r.selected}`));
      assert.equal(a.get('#catalog-selection-mode').textContent,'自動選定');
    }
  }
});

test("手動の長さ保持と赤の不足を明示し、自動へ戻すと図と候補が追従する",async t=>{
  const a=setup(t);a.type('single');
  a.click('#joint-tab-pattern');a.click('[data-pattern="outside"]');
  a.input('#member1Height','120');a.input('#member2Height','150');
  a.click('#catalog [data-length="210"]');
  assert.equal(a.result().required,233);assert.equal(a.result().status,'short');
  assert.equal(a.get('#catalog-selection-mode').textContent,'手動：210 mm固定・23 mm不足');
  assert.equal(a.get('#catalog-auto').hidden,false);
  assert.match(a.get('#catalog .selected.too-short').getAttribute('aria-label'),/選択中・長さ不足/);
  a.input('#member1Height','150');a.input('#member2Height','180');
  assert.equal(a.result().effective,274);assert.equal(a.result().proposal,300);assert.equal(a.result().selected,210);
  assert.equal(a.get('#drawing svg').dataset.effective,'274');assert.equal(a.get('#drawing svg').dataset.selected,'210');
  assert.equal(a.get('#catalog .proposed').dataset.length,'300');
  assert.equal(a.get('#catalog-selection-mode').textContent,'手動：210 mm固定・83 mm不足');
  const restored=setup(t,JSON.parse(a.w.localStorage.getItem(workspaceKey)));
  assert.equal(restored.get('#catalog-selection-mode').textContent,'手動：210 mm固定・83 mm不足');
  a.click('#catalog-auto');
  assert.equal(a.model().candidate,'auto');assert.equal(a.result().effective,274);assert.equal(a.result().selected,300);
  assert.equal(a.get('#drawing svg').dataset.selected,'300');assert.equal(a.get('#catalog .selected').dataset.length,'300');
  assert.equal(a.get('#catalog-auto').hidden,true);assert.equal(a.doc.querySelector('#catalog .selected.too-short'),null);
  assert.match(a.get('#catalog-source').textContent,/赤：選択中で長さ不足/);
  a.click('#undo');assert.equal(a.model().candidate,'210');assert.equal(a.get('#drawing svg').dataset.selected,'210');
  a.click('#redo');assert.equal(a.model().candidate,'auto');assert.equal(a.get('#drawing svg').dataset.selected,'300');
  assert.ok(a.get('#print-drawing').innerHTML.includes('data-selected="300"'));
  a.click('#export');const doc=JSON.parse(await a.downloads.at(-1).text());
  assert.equal(doc.model.candidate,'auto');assert.equal(doc.result.selected,300);
});

test("手動へ戻すボタンで候補欄の高さが変わっても、描画を変更後の領域へ収める",t=>{
  const a=setup(t);a.type('single');a.mode('direct');
  const original=Object.getOwnPropertyDescriptor(a.w.Element.prototype,'clientHeight');
  Object.defineProperty(a.w.Element.prototype,'clientHeight',{configurable:true,get(){
    return this.id==='drawing-canvas'?(a.get('#catalog-auto').hidden?420:300):original.get.call(this);
  }});
  a.input('#effective','200');
  assert.ok(parseFloat(a.get('#drawing svg').style.height)>300);
  a.change('#candidate','210');
  assert.equal(a.get('#catalog-auto').hidden,false);
  assert.ok(parseFloat(a.get('#drawing svg').style.height)<=300);
  a.click('#catalog-auto');
  assert.ok(parseFloat(a.get('#drawing svg').style.height)>300);
});

test("左のボックス穴は穴位置の項目を出さず、有効長の直接入力へ切り替える", (t) => {
  const a = setup(t);
  a.type();
  a.open("leftSeat");
  a.change("#diagram-option", "box");
  assert.equal(a.get("#diagram-title").textContent, "有効長");
  assert.equal(a.model().mode,"direct");
  assert.equal(a.get('[name=mode][value=joint]').disabled,true);
  assert.equal(a.doc.querySelector('#drawing [data-edit="leftBoxPosition"]'),null);
  assert.equal(a.doc.querySelector('#drawing [data-edit="column"]'),null);
  assert.equal(a.get("#leftBoxPosition").type,"hidden");
  assert.equal(a.get("#diagram-value").value, "");
  assert.equal(a.result().ok, false);
  assert.equal(a.get("#drawing svg").dataset.preview, "true");
  a.input("#diagram-value", "235");
  a.click("#close-diagram");
  assert.equal(a.result().effective, 235);
  a.open("rightSeat");
  a.change("#diagram-option", "recess");
  a.click("#close-diagram");
  assert.equal(a.result().effective, 235);
  a.open("leftSeat");
  a.change("#diagram-option", "recess");
  a.click("#close-diagram");
  assert.equal(a.result().effective, 235);
  assert.equal(a.get('[name=mode][value=joint]').disabled,false);
  a.mode("joint");
  assert.equal(a.result().effective,249);
});

test("左のボックス穴で有効長が未入力なら参考図のままにし、入力や保存を補完しない", (t) => {
  for (const boltType of ["", "single", "double"]) {
    const a = setup(t);
    if (boltType) a.type(boltType);
    a.open("leftSeat");
    a.change("#diagram-option", "box");
    const hole = a.get('#drawing [data-row="left-seat"]');
    assert.equal(hole.dataset.seat, "box");
    assert.equal(hole.getAttribute("width"), hole.getAttribute("height"));
    assert.equal(a.doc.querySelector('[data-member-continuation="left"]'), null);
    assert.ok(a.get("#drawing").textContent.includes("有効長 E 未確定"));
    assert.equal(a.model().leftBoxPosition, "");
    assert.equal(a.model().effective, "");
    assert.equal(a.get("#diagram-value").value, "");
    assert.equal(a.get("#print").disabled, true);
    assert.equal(a.get("#download-svg").disabled, true);
    assert.equal(
      JSON.parse(a.w.localStorage.getItem(workspaceKey)).current.model.leftBoxPosition,
      "",
    );
    a.input("#diagram-value", "235");
    assert.equal(a.get('#drawing [data-row="left-seat"]').dataset.positionKnown, "true");
    assert.ok(a.get("#drawing").textContent.includes("有効長 E 235"));
    assert.equal(a.get("#drawing").textContent.includes("柱 105角"), false);
    assert.equal(a.get("#drawing").textContent.includes("左穴まで"), false);
    a.mode("joint");
    assert.equal(a.model().mode,"direct");
    assert.equal(a.model().effective,"235");
    if (boltType) assert.equal(a.result().effective, 235);
  }
});

test("旧ボックス穴の作業データは計算済み有効長を引き継ぎ、移行前の原文を退避する", (t) => {
  const calc = require("../js/calculator.js"), data = require("../data/defaults.json");
  for (const rightSeat of ["box","recess"]) {
    const source = Object.assign(calc.createModel(data), {boltType:"double",leftSeat:"box",rightSeat,leftBoxPosition:"70",candidate:"240",name:"移行確認",note:"メモ継承"});
    const previous = calc.calculate(source,data);
    const workspace = {version:1,current:{model:source,savedId:"existing"},history:[]};
    const raw = JSON.stringify(workspace);
    const a = setup(t,workspace);
    assert.equal(a.model().mode,"direct");
    assert.equal(a.model().effective,String(previous.effective));
    assert.equal(a.result().effective,previous.effective);
    assert.equal(a.result().required,previous.required);
    assert.equal(a.result().selected,previous.selected);
    assert.equal(a.model().candidate,"240");
    assert.equal(a.model().name,source.name);
    assert.equal(a.model().note,source.note);
    assert.equal(a.doc.querySelector('#drawing [data-edit="leftBoxPosition"]'),null);
    const recovery = Object.keys(a.w.localStorage).filter(key=>key.startsWith(workspaceKey+".recovery."));
    assert.equal(recovery.length,1);
    assert.equal(a.w.localStorage.getItem(recovery[0]),raw);
    assert.equal(JSON.stringify(workspace),raw);
  }
  const oldSpec = Object.assign(calc.createModel(data), {specVersion:"2026-10-15-nut-engagement",boltType:"double",leftSeat:"box",leftBoxPosition:"70",leftProjection:"3",rightProjection:"3"});
  const b = setup(t,{version:1,current:{model:oldSpec,savedId:null},history:[]});
  assert.equal(b.result().effective,235);
  assert.match(b.get("#notice-message").textContent,/新基準/);
  assert.match(b.get("#notice-message").textContent,/有効長を直接入力へ/);
});

test("旧ボックス穴が未入力なら有効長も未入力とし、直接入力済みの値は変えない", (t) => {
  const calc = require("../js/calculator.js"), data = require("../data/defaults.json");
  const source = Object.assign(calc.createModel(data), {boltType:"double",leftSeat:"box"});
  const a = setup(t,{version:1,current:{model:source,savedId:null},history:[]});
  assert.equal(a.model().mode,"direct");
  assert.equal(a.model().effective,"");
  assert.equal(a.result().ok,false);
  assert.equal(a.get("#result-selected").textContent,"--");
  source.mode="direct";
  source.effective="400.1";
  const b = setup(t,{version:1,current:{model:source,savedId:null},history:[]});
  assert.equal(b.model().effective,"400.1");
  assert.equal(b.result().effective,400.1);
  assert.equal(Object.keys(b.w.localStorage).filter(key=>key.startsWith(workspaceKey+".recovery.")).length,0);
});

test("退避できない場合も旧入力を画面へ復元し、元の作業データを上書きしない", (t) => {
  const calc = require("../js/calculator.js"), data = require("../data/defaults.json");
  const source = Object.assign(calc.createModel(data), {boltType:"double",leftSeat:"box",leftBoxPosition:"70"});
  const workspace = {version:1,current:{model:source,savedId:null},history:[]};
  const a = setup(t,workspace,1280,null,true);
  assert.equal(a.result().effective,235);
  assert.equal(a.model().mode,"direct");
  assert.equal(a.w.localStorage.getItem(workspaceKey),JSON.stringify(workspace));
  assert.match(a.get("#session-status").textContent,/自動保存できません/);
});

test("旧ボックス穴のJSONと名前付き保存も同じ有効長で開き、原本は変更しない", async (t) => {
  const calc = require("../js/calculator.js"), data = require("../data/defaults.json");
  const source = Object.assign(calc.createModel(data), {boltType:"double",leftSeat:"box",leftBoxPosition:"70"});
  const document = calc.exportDocument(source,data,true);
  const original = JSON.stringify(document);
  const a = setup(t);
  Object.defineProperty(a.get("#import-file"),"files",{configurable:true,value:[{name:"確認.json",size:original.length,text:async()=>original}]});
  a.get("#import-file").dispatchEvent(new a.w.Event("change",{bubbles:true}));
  await new Promise(resolve=>setImmediate(resolve));
  assert.equal(a.result().effective,235);
  assert.equal(a.model().mode,"direct");
  assert.equal(JSON.stringify(document),original);
  const saved = JSON.stringify({version:1,items:[{id:"existing",savedAt:new Date().toISOString(),document}]});
  a.w.localStorage.setItem("bolt-effective-length.saved.v1",saved);
  a.click("#open-saved");
  a.click('#saved-list button[title="開く"]');
  assert.equal(a.result().effective,235);
  assert.equal(a.model().mode,"direct");
  assert.equal(a.w.localStorage.getItem("bolt-effective-length.saved.v1"),saved);
});

test("座金が未入力の途中でも穴の種類と座彫り側の輪郭を更新する", (t) => {
  const a = setup(t);
  a.type("double");
  a.open("leftSeat");
  a.change("#diagram-option", "box");
  a.input("#diagram-value", "235");
  a.open("washer-right");
  a.change("#diagram-option", "custom");
  assert.equal(a.result().ok, false);
  a.change("#leftSeat", "recess");
  assert.equal(a.get('#drawing [data-row="left-seat"]').dataset.seat, "recess");
  assert.ok(a.get('[data-member-continuation="left"]'));
  assert.ok(a.get("#drawing").textContent.includes("有効長 E 未確定"));
  assert.equal(a.model().washers.right.axial, "");
  assert.equal(a.model().leftBoxPosition, "");
  a.open("washer-right");
  a.input("#diagram-axial", "4.5");
  a.input("#diagram-outer", "39");
  assert.equal(a.result().effective, 235);
  assert.ok(a.get("#drawing").textContent.includes("有効長 E 235"));
});

test("座金を図から選択し厚さを自動設定、その他の座金だけ実寸入力", (t) => {
  const a = setup(t);
  a.type();
  a.open("washer-right");
  a.change("#diagram-option", "spring");
  assert.equal(a.model().washers.right.axial, "10.5");
  assert.equal(a.get("#diagram-custom-fields").hidden, true);
  assert.equal(a.result().required, 312);
  a.change("#diagram-option", "custom");
  assert.equal(a.result().ok, false);
  assert.equal(a.get("#diagram-custom-fields").hidden, false);
  a.input("#diagram-axial", "5.1");
  a.input("#diagram-outer", "39");
  assert.equal(a.result().required, 306.6);
  assert.equal(a.get("#washer-right-axial").value, "5.1");
  a.click("#close-diagram");
});

test("有効長を図から調整し警告を消せる、警告があっても印刷できる", (t) => {
  const a = setup(t);
  a.type("single");
  a.mode("direct");
  a.open("effective");
  a.input("#diagram-value", "451");
  a.click("#close-diagram");
  assert.equal(a.result().protrusion.right, 10);
  assert.equal(a.get("#print").disabled, false);
  assert.equal(a.get("#output-confirmation").hidden, true);
  a.click("#print");
  assert.equal(a.printed(), 1);
  a.open("effective");
  a.input("#diagram-value", "453");
  a.click("#close-diagram");
  assert.equal(a.result().protrusion.right, 8);
  assert.equal(a.get("#warnings").textContent, "");
});

test("途中の空欄や小数第2位では結果を消し、入力図から修正・再開できる", (t) => {
  const a = setup(t);
  a.type();
  a.open("column");
  a.input("#diagram-value", "");
  assert.equal(a.result().ok, false);
  assert.equal(a.get("#result-selected").textContent, "--");
  assert.equal(a.get("#drawing svg").dataset.selected, "");
  assert.equal(a.get("#download-svg").disabled, true);
  assert.ok(a.get("#diagram-error").textContent);
  a.click("#close-diagram");
  a.open("column");
  assert.equal(a.get("#diagram-value").value, "");
  a.input("#diagram-value", "105.01");
  assert.equal(a.result().ok, false);
  a.input("#diagram-value", "105");
  assert.equal(a.result().selected, 315);
});

test("図の数値変更と穴選択を元に戻す・やり直す、再読み込みの入力も維持", (t) => {
  const a = setup(t);
  a.type();
  a.open("clearance");
  a.input("#diagram-value", "210");
  a.click("#close-diagram");
  assert.equal(a.result().effective, 287);
  a.click("#undo");
  assert.equal(a.result().effective, 277);
  a.click("#redo");
  assert.equal(a.result().effective, 287);
  const b = setup(t, JSON.parse(a.w.localStorage.getItem(workspaceKey)));
  assert.equal(b.model().clearance, "210");
  assert.equal(b.get("#dimension-details").open, false);
  b.open("clearance");
  assert.equal(b.get("#diagram-value").value, "210");
});

test("キーボードで図を開き、Escで閉じる。縦図も同じ入力先につながる", (t) => {
  const a = setup(t);
  a.type();
  a.get('#drawing [data-edit="column"]').dispatchEvent(
    new a.w.KeyboardEvent("keydown", { key: "Enter", bubbles: true }),
  );
  assert.equal(a.get("#diagram-editor").hidden, false);
  a.get("#diagram-editor").dispatchEvent(
    new a.w.KeyboardEvent("keydown", {
      key: "Escape",
      bubbles: true,
      cancelable: true,
    }),
  );
  assert.equal(a.get("#diagram-editor").hidden, true);
  a.change("#direction", "vertical");
  a.open("column");
  a.input("#diagram-value", "120");
  assert.equal(a.result().effective, 292);
  assert.ok(
    a.get("#drawing svg").getAttribute("viewBox").startsWith("0 0 750"),
  );
});

test("従来の保存名・メモも残し、保存とJSON・SVG書出しは同じ計算結果", async (t) => {
  const a = setup(t);
  a.type();
  a.input("#name", "入力図テスト");
  a.input("#note", "確認用");
  a.save();
  const saved = JSON.parse(
    a.w.localStorage.getItem("bolt-effective-length.saved.v1"),
  );
  assert.equal(saved.items[0].document.model.name, "入力図テスト");
  a.click("#export");
  const doc = JSON.parse(await a.downloads.at(-1).text());
  assert.equal(doc.result.effective, 277);
  a.click("#download-svg");
  const svg = await a.downloads.at(-1).text();
  assert.ok(!svg.includes("data-edit="));
  assert.ok(svg.includes('data-selected="315"'));
  assert.ok(!a.get("#print-drawing").innerHTML.includes("data-edit="));
  assert.ok(
    !a.w.BoltDrawing.render(a.result(), a.w.BOLT_DEFAULTS, {
      print: true,
      interactive: true,
    }).includes("data-edit="),
  );
});

test("保存は名前を確認してから行い、空欄・キャンセル・Escでは構成を保存しない", (t) => {
  const a = setup(t);
  a.type();
  const before = a.model();
  a.click("#save");
  assert.equal(a.get("#save-name-dialog").open,true);
  assert.equal(a.w.localStorage.getItem("bolt-effective-length.saved.v1"),null);
  a.input("#save-name","   ");
  a.get("#save-name-form").dispatchEvent(new a.w.Event("submit",{bubbles:true,cancelable:true}));
  assert.equal(a.get("#save-name-dialog").open,true);
  assert.match(a.get("#save-name-error").textContent,/入力/);
  a.click("#cancel-save-name");
  assert.deepEqual(a.model(),before);
  assert.equal(a.w.localStorage.getItem("bolt-effective-length.saved.v1"),null);
  a.click("#save");
  a.get("#save-name-dialog").dispatchEvent(new a.w.Event("cancel",{cancelable:true}));
  a.get("#save-name-dialog").close();
  assert.deepEqual(a.model(),before);
});

test("確認した名前で保存し、更新・別保存・Ctrl+Sでも確認を通す", (t) => {
  const a = setup(t);
  a.type();
  const items = () => JSON.parse(a.w.localStorage.getItem("bolt-effective-length.saved.v1")).items;
  a.save("  保存検証  ");
  assert.equal(items()[0].document.model.name,"保存検証");
  const id = items()[0].id;
  a.save("名前の変更");
  assert.equal(items().length,1);
  assert.equal(items()[0].id,id);
  assert.equal(items()[0].document.model.name,"名前の変更");
  a.save("別の構成",true);
  assert.equal(items().length,2);
  assert.notEqual(items()[1].id,id);
  a.doc.body.dispatchEvent(new a.w.KeyboardEvent("keydown",{key:"s",ctrlKey:true,bubbles:true,cancelable:true}));
  assert.equal(a.get("#save-name-dialog").open,true);
  assert.equal(a.get("#save-name").value,"別の構成");
  a.click("#cancel-save-name");
  assert.equal(items().length,2);
});

test("320・700・1440の幅でも編集先・入力・数値は一致し、図を表示領域へ収める", (t) => {
  for (const width of [320, 700, 1440]) {
    const a = setup(t, null, width);
    a.type();
    a.open("clearance");
    a.input("#diagram-value", "210");
    assert.equal(a.result().effective, 287);
    assert.ok(parseFloat(a.get("#drawing svg").style.width) <= width-40);
    assert.ok(parseFloat(a.get("#drawing svg").style.height) <= 490);
    assert.equal(
      a.get("#diagram-editor").parentElement.id,
      "diagram-workbench",
    );
  }
});

test("図入力後の構成を保存一覧から開け、JSONの読込と不正JSON拒否も維持", async (t) => {
  const a = setup(t);
  a.type();
  a.open("clearance");
  a.input("#diagram-value", "210");
  a.click("#close-diagram");
  a.save();
  a.click("#reset");
  a.click("#open-saved");
  a.click('#saved-list button[title="開く"]');
  assert.equal(a.result().effective, 287);
  const doc = a.w.BoltCalc.exportDocument(a.model(), a.w.BOLT_DEFAULTS);
  doc.model.clearance = "220";
  const file = a.get("#import-file");
  Object.defineProperty(file, "files", {
    configurable: true,
    value: [
      { name: "input.json", size: 300, text: async () => JSON.stringify(doc) },
    ],
  });
  file.dispatchEvent(new a.w.Event("change", { bubbles: true }));
  await new Promise((resolve) => setImmediate(resolve));
  assert.equal(a.result().effective, 297);
  a.open("clearance");
  assert.equal(a.get("#diagram-value").value, "220");
  a.click("#close-diagram");
  Object.defineProperty(file, "files", {
    configurable: true,
    value: [{ name: "bad.json", size: 4, text: async () => "bad" }],
  });
  file.dispatchEvent(new a.w.Event("change", { bubbles: true }));
  await new Promise((resolve) => setImmediate(resolve));
  assert.equal(a.result().effective, 297);
});

test("旧自動保存は原文を退避し、かかり量の訂正を通知して候補を再計算", (t) => {
  const calc = require("../js/calculator.js"),
    data = require("../data/defaults.json");
  const legacy = calc.createModel(data);
  Object.assign(legacy, {
    specVersion: "2026-10-09-bolt-depth",
    boltType: "double",
    leftTightening: "3",
    rightTightening: "3",
  });
  delete legacy.leftProjection;
  delete legacy.rightProjection;
  const workspace = {
    version: 1,
    current: { model: legacy, savedId: null },
    history: [{ model: legacy, savedId: null }],
    catalogVersions: { double: data.catalogs.double.version },
  };
  const raw = JSON.stringify(workspace);
  const a = setup(t, workspace);
  const recovery = Object.keys(a.w.localStorage).filter((key) =>
    key.startsWith(workspaceKey + ".recovery."),
  );
  assert.equal(recovery.length, 1);
  assert.equal(a.w.localStorage.getItem(recovery[0]), raw);
  assert.equal(a.model().specVersion, data.specVersion);
  assert.equal(a.model().rightProjection, "10");
  assert.equal(a.result().required, 306);
  assert.equal(a.result().selected, 315);
  assert.equal(a.get("#result-available").textContent, "左 14.5\n右 14.5");
  assert.equal(a.get("#result-engaged").textContent, "左 10 mm / 右 10 mm");
  assert.equal(
    a.get("#result-protruding").textContent,
    "左 4.5 mm / 右 4.5 mm",
  );
  assert.ok(a.doc.body.textContent.includes("必要長と候補を確認してください"));
});

test("上段のかかり量は座金から先端まで。ナット内10と外3.5なら左右13.5", async (t) => {
  const a = setup(t);
  a.type();
  a.mode("direct");
  a.input("#effective", "264");
  assert.equal(a.result().selected, 300);
  assert.equal(a.get("#result-available").textContent, "左 13.5\n右 13.5");
  assert.equal(a.get("#result-engaged").textContent, "左 10 mm / 右 10 mm");
  assert.equal(
    a.get("#result-protruding").textContent,
    "左 3.5 mm / 右 3.5 mm",
  );
  assert.equal(a.doc.querySelector("#result-end"), null);
  const metric = a.get("#result-available").closest(".metric");
  assert.ok(metric.classList.contains("projection-metric"));
  assert.ok(metric.textContent.includes("かかり量 (mm)"));
  assert.ok(
    !a.get("#result-section").textContent.includes("座金・最低かかり量"),
  );
  assert.ok(
    a
      .get("#print-conditions")
      .textContent.includes("かかり量：左 13.5 mm / 右 13.5 mm"),
  );
  for (const id of ["print-drawing"])
    assert.ok(
      !a.get(`#${id}`).textContent.replace(/\s+/g, "").includes("かかり量13.5"),
    );
  a.click("#export");
  const doc = JSON.parse(await a.downloads.at(-1).text());
  assert.equal(doc.version, 6);
  assert.equal(doc.result.endLength, 29);
  assert.equal(doc.result.projection.left, 13.5);
  assert.equal(doc.result.projection.right, 13.5);
  a.click("#download-svg");
  const svg = await a.downloads.at(-1).text();
  assert.ok(svg.includes("かかり量 13.5"));
});

test("かかり量は左右別々。片引きは右のみ、最低値やナット厚に置き換えない", (t) => {
  const a = setup(t);
  a.type();
  a.mode("direct");
  a.input("#effective", "276.9");
  assert.equal(a.get("#result-available").textContent, "左 14.5\n右 14.6");
  a.input("#effective", "276");
  a.input("#rightProjection", "20");
  assert.equal(a.get("#result-available").textContent, "左 10\n右 20");
  a.input("#rightProjection", "10");
  a.type("single");
  a.input("#effective", "277");
  assert.equal(a.get("#result-available").textContent, "右 14");
  a.input("#effective", "131");
  assert.equal(a.get("#result-available").textContent, "右 10");
  assert.ok(
    a
      .get("#rightProjection")
      .closest(".field")
      .textContent.includes("右の最低かかり量"),
  );
});

test("かかり量は未到達・候補なし・途中入力を数値に見せず、保存からの復帰も一致", (t) => {
  const a = setup(t);
  a.type();
  a.mode("direct");
  a.input("#effective", "264");
  const b = setup(t, JSON.parse(a.w.localStorage.getItem(workspaceKey)));
  assert.equal(b.get("#result-available").textContent, "左 13.5\n右 13.5");
  a.change("#candidate", "210");
  assert.equal(a.get("#result-available").textContent, "左 10\n右 未到達");
  a.change("#candidate", "auto");
  a.input("#effective", "601");
  assert.equal(a.get("#result-available").textContent, "--");
  a.input("#effective", "");
  assert.equal(a.get("#result-available").textContent, "--");
  assert.equal(a.get("#result-engaged").textContent, "--");
  assert.equal(a.get("#result-protruding").textContent, "--");
});

function step(a, id, direction) {
  a.click(`[data-input="${id}"][data-step="${direction}"]`);
}

test("数値欄の右側に上下ボタン、ラベル関連付け・アイコン・固定寸法の保護を維持", (t) => {
  const a = setup(t);
  a.w.eval(fs.readFileSync(path.join(root, "vendor/lucide.min.js"), "utf8"));
  a.w.lucide.createIcons();
  for (const input of a.doc.querySelectorAll('input[inputmode="decimal"]')) {
    const box = input.closest(".number-input");
    assert.ok(box, input.id);
    assert.equal(box.querySelectorAll("[data-step]").length, 2);
    assert.ok(input.labels.length > 0, input.id);
    for (const button of box.querySelectorAll("[data-step]")) {
      assert.equal(button.type, "button");
      assert.equal(button.getAttribute("aria-controls"), input.id);
      assert.ok(button.title.includes("1 mm"));
      assert.equal(button.closest("label"), null);
      assert.ok(button.querySelector("svg"));
      if (input.readOnly) assert.equal(button.disabled, true);
    }
  }
  assert.equal(a.get("#name").closest(".number-input"), null);
  assert.equal(a.get("#note").closest(".number-input"), null);
});

test("図の有効長を上下1 mmずつ変更し、小数部分・手入力・フォーカスを維持", (t) => {
  const a = setup(t);
  a.type();
  a.mode("direct");
  a.open("effective");
  step(a, "diagram-value", 1);
  assert.equal(a.get("#diagram-value").value, "278");
  assert.equal(a.get("#effective").value, "278");
  assert.equal(a.result().effective, 278);
  assert.equal(a.get("#diagram-editor").hidden, false);
  step(a, "diagram-value", -1);
  assert.equal(a.result().effective, 277);
  a.input("#diagram-value", "277.5");
  step(a, "diagram-value", 1);
  assert.equal(a.model().effective, "278.5");
  assert.equal(a.get("#drawing svg").dataset.effective, "278.5");
  step(a, "diagram-value", -1);
  assert.equal(a.model().effective, "277.5");
  a.get("#diagram-value").dispatchEvent(
    new a.w.KeyboardEvent("keydown", {
      key: "ArrowUp",
      bubbles: true,
      cancelable: true,
    }),
  );
  assert.equal(a.result().effective, 278.5);
  assert.equal(a.doc.activeElement.id, "diagram-value");
  a.get("#diagram-value").dispatchEvent(
    new a.w.KeyboardEvent("keydown", {
      key: "ArrowDown",
      bubbles: true,
      cancelable: true,
    }),
  );
  assert.equal(a.result().effective, 277.5);
  a.input("#diagram-value", "280.2");
  assert.equal(a.result().effective, 280.2);
});

test("柱・穴位置・詳細の値を上下ボタンで変更し、左右の穴と縦図も同じ入力へ反映", (t) => {
  const a = setup(t);
  a.type();
  a.open("column");
  step(a, "diagram-value", 1);
  assert.equal(a.model().column, "106");
  assert.equal(a.result().effective, 278);
  a.click("#close-diagram");
  a.open("clearance");
  step(a, "diagram-value", -1);
  assert.equal(a.model().clearance, "199");
  assert.equal(a.result().effective, 277);
  a.click("#close-diagram");
  a.change("#leftSeat", "box");
  a.change("#direction", "vertical");
  a.open("effective");
  a.input("#diagram-value", "235");
  step(a, "diagram-value", 1);
  assert.equal(a.model().effective, "236");
  assert.equal(a.result().effective, 236);
  a.click("#close-diagram");
  assert.equal(a.doc.querySelector('#drawing [data-edit="leftBoxPosition"]'),null);
  a.change("#leftSeat", "recess");
  a.mode("joint");
  assert.equal(a.result().effective,277);
  a.open("clearance");
  assert.equal(a.get("#diagram-value").value, "199");
});

test("空欄や不正な数値は上下ボタンで補完・丸めせず、手入力の訂正後に再開", (t) => {
  const a = setup(t);
  a.type();
  a.mode("direct");
  a.open("effective");
  for (const value of ["", "277.55", "1e3", "abc", "-1"]) {
    a.input("#diagram-value", value);
    for (const direction of [1, -1]) {
      assert.equal(
        a.get(`[data-input="diagram-value"][data-step="${direction}"]`)
          .disabled,
        true,
      );
      step(a, "diagram-value", direction);
    }
    assert.equal(a.model().effective, value);
    assert.equal(a.get("#result-selected").textContent, "--");
  }
  a.input("#diagram-value", "277.1");
  for (let i = 0; i < 10; i++) step(a, "diagram-value", 1);
  assert.equal(a.model().effective, "287.1");
  for (let i = 0; i < 10; i++) step(a, "diagram-value", -1);
  assert.equal(a.model().effective, "277.1");
});

test("数値の最小・最大境界は1 mm刻みを崩さず、最低かかり10 mmと0 mmの穴位置を維持", (t) => {
  const a = setup(t);
  a.type();
  a.mode("direct");
  a.input("#effective", "0.5");
  assert.equal(
    a.get('[data-input="effective"][data-step="-1"]').disabled,
    true,
  );
  step(a, "effective", -1);
  assert.equal(a.model().effective, "0.5");
  step(a, "effective", 1);
  assert.equal(a.model().effective, "1.5");
  a.input("#effective", "10000");
  assert.equal(a.get('[data-input="effective"][data-step="1"]').disabled, true);
  step(a, "effective", 1);
  assert.equal(a.model().effective, "10000");
  step(a, "effective", -1);
  assert.equal(a.model().effective, "9999");
  assert.equal(
    a.get('[data-input="rightProjection"][data-step="-1"]').disabled,
    true,
  );
  step(a, "rightProjection", 1);
  assert.equal(a.model().rightProjection, "11");
  step(a, "rightProjection", -1);
  assert.equal(a.model().rightProjection, "10");
  a.input("#clearance", "0");
  assert.equal(
    a.get('[data-input="clearance"][data-step="-1"]').disabled,
    true,
  );
  step(a, "clearance", 1);
  assert.equal(a.model().clearance, "1");
  step(a, "clearance", -1);
  assert.equal(a.model().clearance, "0");
});

test("座金の再描画後も上下ボタンは重複せず、固定値と手入力可能な寸法を区別", (t) => {
  const a = setup(t);
  a.type();
  a.open("washer-right");
  a.change("#diagram-option", "flat");
  const fixed = a.get('[data-input="diagram-axial"][data-step="1"]');
  assert.equal(fixed.disabled, true);
  step(a, "diagram-axial", 1);
  assert.equal(a.model().washers.right.axial, "4.5");
  assert.equal(a.get('#diagram-custom-fields').hidden,true);
  assert.equal(a.get('[data-input="diagram-outer"][data-step="1"]').disabled,true);
  step(a, "diagram-outer", 1);
  assert.equal(a.model().washers.right.outer, "39");
  a.change("#diagram-option", "custom");
  a.input("#diagram-axial", "5.1");
  a.input("#diagram-outer", "39");
  step(a, "diagram-outer", 1);
  assert.equal(a.model().washers.right.outer, "40");
  step(a, "diagram-axial", 1);
  assert.equal(a.model().washers.right.axial, "6.1");
  assert.equal(a.get("#washer-right-axial").value, "6.1");
  a.click("#close-diagram");
  step(a, "washer-right-axial", -1);
  assert.equal(a.model().washers.right.axial, "5.1");
  assert.equal(
    a.doc.querySelectorAll('[data-input="washer-right-axial"]').length,
    2,
  );
  assert.equal(a.doc.querySelectorAll("label button[data-step]").length, 0);
});

test("平座金を使っていた自動保存も39 mmで復元し、選定長・保存・印刷を維持する",async t=>{
  const calc=require('../js/calculator.js'),data=require('../data/defaults.json');
  const legacy=calc.createModel(data);legacy.boltType='single';
  for(const side of ['left','right'])legacy.washers[side]={partId:'flat',axial:'4.5',outer:''};
  const workspace={version:1,current:{model:legacy,savedId:null},history:[]},before=JSON.stringify(workspace);
  const a=setup(t,workspace);
  assert.equal(a.result().ok,true);assert.equal(a.result().required,296);assert.equal(a.result().selected,300);
  for(const side of ['left','right']){
    assert.equal(a.model().washers[side].outer,'39');
    assert.equal(a.get(`#drawing [data-row="washer-${side}"]`).hasAttribute('stroke-dasharray'),false);
  }
  assert.ok(!a.get('#warnings').textContent.includes('外形は未設定'));
  a.open('washer-right');assert.match(a.get('#diagram-part-size').textContent,/厚さ 4.5 mm \/ 外形 39 mm/);
  assert.equal(a.get('#diagram-custom-fields').hidden,true);a.click('#close-diagram');
  a.save('座金確認');a.click('#export');const doc=JSON.parse(await a.downloads.at(-1).text());
  assert.equal(doc.model.washers.right.outer,'39');assert.equal(doc.result.selected,300);
  assert.match(a.get('#print-conditions').textContent,/平座金：厚さ 4.5 \/ 外形 39 mm/);
  assert.equal(JSON.stringify(workspace),before);
});

test("上下変更で飛び出し警告を再計算し、印刷・保存・SVG・履歴も同じ数値", async (t) => {
  const a = setup(t);
  a.type("single");
  a.mode("direct");
  a.input("#effective", "450");
  a.open("effective");
  assert.equal(a.result().protrusion.right, 11);
  step(a, "diagram-value", 1);
  assert.equal(a.result().protrusion.right, 10);
  assert.equal(a.get("#warnings").textContent, "");
  assert.equal(a.get("#print").disabled, false);
  a.click("#close-diagram");
  a.click("#undo");
  assert.equal(a.result().effective, 450);
  a.click("#redo");
  assert.equal(a.result().effective, 451);
  const b = setup(t, JSON.parse(a.w.localStorage.getItem(workspaceKey)));
  assert.equal(b.result().effective, 451);
  a.save();
  a.click("#export");
  const doc = JSON.parse(await a.downloads.at(-1).text());
  assert.equal(doc.result.effective, 451);
  a.click("#download-svg");
  assert.ok((await a.downloads.at(-1).text()).includes('data-effective="451"'));
  assert.ok(
    a.get("#print-conditions").textContent.includes("かかり量：右 20 mm"),
  );
});

test("狭い画面設定でも上下ボタンの入力先と1 mm増減は一致し、キーボードでも操作可能", (t) => {
  for (const width of [320, 700, 1440]) {
    const a = setup(t, null, width);
    a.type();
    a.open("clearance");
    const button = a.get('[data-input="diagram-value"][data-step="1"]');
    button.focus();
    button.click();
    assert.equal(a.model().clearance, "201");
    assert.equal(a.doc.activeElement, button);
    step(a, "diagram-value", -1);
    assert.equal(a.model().clearance, "200");
    assert.equal(a.get("#diagram-editor").hidden, false);
  }
});

test("編集欄は図と同じ領域の非モーダル。暗幕や操作制限なしで図の編集先を切り替える", (t) => {
  const a = setup(t);
  let modalCount = 0;
  a.w.HTMLDialogElement.prototype.showModal = () => {
    modalCount++;
  };
  a.type();
  a.open("clearance");
  assert.equal(a.get("#diagram-editor").tagName, "SECTION");
  assert.equal(a.get("#diagram-editor").hidden, false);
  assert.equal(
    a.get("#diagram-editor").closest(".drawing-section"),
    a.get("#drawing-viewport").closest(".drawing-section"),
  );
  assert.equal(a.get("#diagram-workbench").classList.contains("editing"), true);
  assert.equal(a.get("#diagram-workbench").querySelector('[aria-modal="true"], [inert]'), null);
  a.input("#diagram-value", "220");
  a.open("column");
  assert.equal(a.get("#diagram-title").textContent, "柱の幅");
  assert.equal(a.model().clearance, "220");
  step(a, "diagram-value", 1);
  assert.equal(a.result().effective, 298);
  a.click("#zoom-reset");
  assert.equal(a.get("#zoom-label").textContent, "全体表示");
  assert.equal(a.get("#diagram-editor").hidden, false);
  a.open("washer-left");
  assert.equal(modalCount, 0);
  a.click("#close-diagram");
  assert.equal(
    a.get("#diagram-workbench").classList.contains("editing"),
    false,
  );
});

test("編集欄を開いたまま詳細側を変更しても入力が同期し、方式変更では使えない欄を閉じる", (t) => {
  const a = setup(t);
  a.type();
  a.mode("direct");
  a.open("effective");
  a.input("#effective", "280.5");
  assert.equal(a.get("#diagram-value").value, "280.5");
  step(a, "diagram-value", 1);
  assert.equal(a.get("#effective").value, "281.5");
  a.input("#effective", "");
  assert.equal(a.get("#diagram-value").value, "");
  a.input("#diagram-value", "277");
  assert.equal(a.result().effective, 277);
  a.mode("joint");
  assert.equal(a.get("#diagram-editor").hidden, true);
  a.open("clearance");
  a.get("#diagram-value").dispatchEvent(
    new a.w.KeyboardEvent("keydown", {
      key: "Escape",
      bubbles: true,
      cancelable: true,
    }),
  );
  assert.equal(a.get("#diagram-editor").hidden, true);
  const css = fs.readFileSync(path.join(root, "styles.css"), "utf8");
  assert.ok(!css.includes("#diagram-editor::backdrop"));
  assert.ok(css.includes(".diagram-workbench.editing"));
});

function rectangle(left, top, width, height) {
  return { left, top, right: left + width, bottom: top + height, width, height };
}

function editorGeometry(a, targetRect, editorRect = () => rectangle(0, 0, 280, 190)) {
  a.w.SVGElement.prototype.getBoundingClientRect = function () {
    return targetRect(this);
  };
  a.w.HTMLElement.prototype.getBoundingClientRect = function () { return targetRect(this); };
  a.get("#diagram-editor").getBoundingClientRect = editorRect;
}

test("押した数値のすぐ下に変更欄を置き、画面右下では上へ移して画面内に収める", (t) => {
  const a = setup(t, null, 1440);
  let box = rectangle(400, 300, 100, 40);
  editorGeometry(a, () => box);
  let scrollCount = 0;
  a.get("#diagram-editor").scrollIntoView = () => scrollCount++;
  a.open("column");
  const editor = a.get("#diagram-editor");
  assert.equal(editor.style.left, "310px");
  assert.equal(editor.style.top, "348px");
  assert.equal(editor.dataset.placement, "below");
  assert.equal(scrollCount, 0);
  assert.equal(a.get('#drawing .editing-target').dataset.edit, "column");
  assert.equal(a.get('#drawing .editing-target').getAttribute("aria-expanded"), "true");

  box = rectangle(1300, 790, 100, 40);
  a.open("clearance");
  assert.equal(editor.style.left, "1148px");
  assert.equal(editor.style.top, "592px");
  assert.equal(editor.dataset.placement, "above");
  box = rectangle(0, 20, 100, 40);
  a.w.dispatchEvent(new a.w.Event("resize"));
  assert.equal(editor.style.left, "12px");
  assert.equal(editor.style.top, "68px");
});

test("同じ穴の図形と説明文字を区別し、実際に押したほうを変更欄の基準にする", (t) => {
  const a = setup(t, null, 1440);
  editorGeometry(a, (element) =>
    rectangle(element.matches("button") || element.querySelector(".edit-hit") ? 900 : 300, 300, 80, 40),
  );
  const targets = () => a.doc.querySelectorAll('#drawing [data-edit="rightSeat"]');
  assert.equal(targets().length, 2);
  targets()[1].dispatchEvent(new a.w.MouseEvent("click", { bubbles: true }));
  assert.equal(a.get("#diagram-editor").style.left, "800px");
  assert.equal(targets()[1].classList.contains("editing-target"), true);
  a.change("#diagram-option", "recess");
  assert.equal(a.get("#diagram-editor").style.left, "800px");
  assert.equal(targets()[1].classList.contains("editing-target"), true);
  a.click("#close-diagram");
  assert.equal(a.doc.activeElement, targets()[1]);
  assert.equal(a.doc.querySelector("#drawing .editing-target"), null);
  targets()[0].dispatchEvent(new a.w.MouseEvent("click", { bubbles: true }));
  assert.equal(a.get("#diagram-editor").style.left, "200px");
});

test("数値変更による図の再描画と、全体表示・向き変更に編集欄が追従する", (t) => {
  const a = setup(t, null, 1440);
  let scroll = 0;
  editorGeometry(a, () =>
    rectangle(400 + Number(a.model().clearance) - 200 - scroll, 300, 100, 40),
  );
  a.type();
  a.open("clearance");
  const first = a.get("#drawing .editing-target");
  a.input("#diagram-value", "220");
  assert.notEqual(a.get("#drawing .editing-target"), first);
  assert.equal(a.get("#diagram-editor").style.left, "330px");
  assert.equal(a.get("#diagram-value").value, "220");
  scroll = 80;
  a.get("#drawing-viewport").dispatchEvent(new a.w.Event("scroll"));
  assert.equal(a.get("#diagram-editor").style.left, "250px");
  scroll = 30;
  a.click("#zoom-reset");
  assert.equal(a.get("#diagram-editor").style.left, "300px");
  a.change("#direction", "vertical");
  assert.equal(a.get("#diagram-editor").hidden, false);
  assert.equal(a.get("#drawing .editing-target").dataset.edit, "clearance");
});

test("狭い画面・低い画面では変更欄を画面内に保ち、入る場合は図の横へ避ける", (t) => {
  for (const width of [320, 390, 700, 1440]) {
    const a = setup(t, null, width);
    a.w.innerHeight = 240;
    const editorWidth = Math.min(280, width - 24);
    editorGeometry(
      a,
      () => rectangle(width / 2 - 40, 100, 80, 40),
      () => rectangle(0, 0, editorWidth, 190),
    );
    a.open("column");
    const editor = a.get("#diagram-editor");
    assert.ok(parseFloat(editor.style.left) >= 12);
    assert.ok(parseFloat(editor.style.left) + editorWidth <= width - 12);
    assert.ok(parseFloat(editor.style.top) >= 12);
    assert.ok(parseFloat(editor.style.top) + 190 <= 228);
    assert.equal(editor.style.maxHeight, "216px");
    if (width >= 700) assert.equal(editor.dataset.placement, "right");
  }
});

test("画面キーボードで見える範囲が変わっても、変更欄はその範囲に収まる", (t) => {
  const a = setup(t, null, 390, (w) => Object.assign(new w.EventTarget(), {
    width: 390, height: 700, offsetLeft: 0, offsetTop: 0,
  }));
  editorGeometry(a, () => rectangle(200, 400, 80, 40));
  a.open("column");
  Object.assign(a.w.visualViewport, {
    width: 320, height: 260, offsetLeft: 20, offsetTop: 80,
  });
  a.w.visualViewport.dispatchEvent(new a.w.Event("resize"));
  const editor = a.get("#diagram-editor");
  assert.equal(editor.style.maxWidth, "296px");
  assert.equal(editor.style.maxHeight, "236px");
  assert.ok(parseFloat(editor.style.left) >= 32);
  assert.ok(parseFloat(editor.style.left) + 280 <= 328);
  assert.ok(parseFloat(editor.style.top) >= 92);
  assert.ok(parseFloat(editor.style.top) + 190 <= 328);
  assert.equal(a.doc.activeElement, a.get("#diagram-value"));
});

test("欄外を押すと閉じ、変更対象・全体表示の操作中は閉じない", (t) => {
  const a = setup(t);
  a.open("column");
  const pointer = (selector) => a.get(selector).dispatchEvent(
    new a.w.MouseEvent("pointerdown", { bubbles: true }),
  );
  for (const selector of ["#diagram-value", "#zoom-reset", "#column", '#drawing [data-edit="clearance"]']) {
    pointer(selector);
    assert.equal(a.get("#diagram-editor").hidden, false);
  }
  a.get("#name").focus();
  pointer("#name");
  assert.equal(a.get("#diagram-editor").hidden, true);
  assert.equal(a.doc.activeElement, a.get("#name"));
});

test("座金寸法の欄が増えても位置を更新し、変更欄のために図の幅や高さを変えない", (t) => {
  const a = setup(t, null, 1440);
  editorGeometry(
    a,
    () => rectangle(400, 550, 80, 40),
    () => rectangle(0, 0, 280, a.get("#diagram-custom-fields").hidden ? 190 : 310),
  );
  a.type();
  const drawingWidth = a.get("#drawing").style.width;
  a.open("washer-right");
  assert.equal(a.get("#diagram-editor").dataset.placement, "below");
  a.change("#diagram-option", "custom");
  assert.equal(a.get("#diagram-editor").dataset.placement, "above");
  assert.equal(a.get("#diagram-editor").style.top, "232px");
  assert.equal(a.get("#drawing").style.width, drawingWidth);
  const css = fs.readFileSync(path.join(root, "styles.css"), "utf8");
  assert.ok(!css.includes("minmax(0, 1fr) 264px"));
  assert.ok(!css.includes("max-height: 42dvh"));
});

test("形式5の自動保存を原文退避し、3 mm指定だけ10 mmへ引き上げて手動候補を保持", (t) => {
  const calc = require("../js/calculator.js"),
    data = require("../data/defaults.json");
  const legacy = Object.assign(calc.createModel(data), {
    specVersion: "2026-10-15-nut-engagement",
    boltType: "double",
    leftProjection: "3",
    rightProjection: "15",
    candidate: "300",
  });
  const workspace = {
    version: 1,
    current: { model: legacy, savedId: null },
    history: [],
  };
  const a = setup(t, workspace);
  assert.equal(a.model().leftProjection, "10");
  assert.equal(a.model().rightProjection, "15");
  assert.equal(a.model().candidate, "300");
  assert.equal(a.model().clearance, "200");
  assert.equal(a.result().status, "short");
  const key = Object.keys(a.w.localStorage).find((key) =>
    key.startsWith(workspaceKey + ".recovery."),
  );
  assert.equal(a.w.localStorage.getItem(key), JSON.stringify(workspace));
  assert.ok(a.get("#notice-message").textContent.includes("10 mm以上"));
});


test("穴を逃がす片引きは座彫り側が頭となり、左のナット設定が保存・反転・印刷へ追従する", async t => {
  const a=setup(t);a.type("single");a.click("#joint-tab-pattern");a.click('[data-pattern="offset"]');
  a.input("#centerDistance","150");a.input("#boxOffset","30");
  assert.equal(a.result().effective,257);assert.equal(a.result().headSide,"right");
  assert.equal(a.get('#drawing [data-integrated-head]').dataset.headSide,"right");
  assert.ok(a.doc.querySelector('#drawing [data-row="nut-left"]'));
  assert.equal(a.doc.querySelector('#drawing [data-row="nut-right"]'),null);
  assert.equal(a.doc.querySelector('#drawing [data-edit="rightProjection"]'),null);
  assert.equal(a.get("#right-tightening-field").hidden,true);assert.equal(a.get("#left-tightening-field").hidden,false);
  a.open("leftProjection");a.input("#diagram-value","15");a.click("#close-diagram");
  assert.equal(a.result().projection.requestedLeft,15);assert.equal(a.result().projection.requestedRight,0);
  assert.match(a.get("#result-available").textContent,/左/);
  a.click("#mirror-drawing");
  assert.equal(a.get("#drawing svg").dataset.mirrored,"true");
  assert.equal(a.get('#print-drawing [data-integrated-head]').dataset.headSide,"right");
  assert.equal(a.doc.querySelector('#print-drawing [data-row="nut-right"]'),null);
  a.save("頭位置の検証");const restored=setup(t,JSON.parse(a.w.localStorage.getItem(workspaceKey)));
  assert.equal(restored.result().headSide,"right");assert.equal(restored.model().leftProjection,"15");
  restored.click("#download-svg");assert.match(await restored.downloads.at(-1).text(),/data-head-side="right"/);
  restored.type("double");assert.equal(restored.result().headSide,null);
  assert.ok(restored.doc.querySelector('#drawing [data-row="nut-left"]'));assert.ok(restored.doc.querySelector('#drawing [data-row="nut-right"]'));
});
