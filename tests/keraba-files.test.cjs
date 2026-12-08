const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { JSDOM, VirtualConsole } = require("jsdom");

function cloud() {
  const files = new Map(), calls = [];
  let revision = 0;
  const key = (name, owner = 'a'.repeat(64)) => owner + ':' + name;
  const put = (name, doc, owner) => {
    const file = { sha: String(++revision), text: JSON.stringify(doc) };
    files.set(key(name, owner), file);
    return file;
  };
  return { files, calls, put, file: (name, owner) => files.get(key(name, owner)), async fetcher(url, options) {
    calls.push({ url, options });
    const body = JSON.parse(options.body), owner = options.headers['X-Keraba-Owner'];
    const path = key(body.name, owner), previous = files.get(path);
    if (body.action === 'list') return Response.json({ items: [...files].filter(([path]) => path.startsWith(owner + ':')).map(([path, file]) => ({ path: path.slice(65), name: path.slice(65), sha: file.sha })) });
    if (body.action === 'save') {
      if ((previous ? Number(previous.sha) : null) !== body.revision) return Response.json(
        body.revision===null && previous ? {existingRevision:previous.sha} : {}, {status:409});
      const file = { sha: String(++revision), text: JSON.stringify(body.document) };
      files.set(path, file);
      return Response.json({ path: body.name, sha: file.sha });
    }
    if (!previous) return new Response('', { status: 404 });
    return Response.json({ path: body.name, sha: previous.sha, text: previous.text });
  } };
}

async function settled(a) {
  for (let i = 0; i < 100; i++) {
    await new Promise(resolve => setImmediate(resolve));
    if (![...a.w.document.querySelectorAll('dialog')].some(el => el.getAttribute('aria-busy') === 'true')) return;
  }
  throw new Error('通信待ちが終わりません');
}
async function submit(a, id) {
  a.get(id).dispatchEvent(new a.w.Event('submit', { bubbles: true, cancelable: true }));
  await settled(a);
}
async function openCloud(a, name) {
  a.get('btnOpenProject').click();
  await settled(a);
  [...a.get('cloudProjectList').children].find(el => el.textContent === name).click();
  await settled(a);
}

function keraba(t, { blocked = false, fetcher, owner = 'a'.repeat(64), hash = '', saved = {} } = {}) {
  const errors = [];
  const console = new VirtualConsole();
  console.on("jsdomError", (error) => errors.push(error.message));
  const dom = new JSDOM(fs.readFileSync(path.join(__dirname, "../apps/keraba/index.html"), "utf8"), {
    url: "https://example.test/tools/apps/keraba/" + hash,
    runScripts: "dangerously", pretendToBeVisual: true, virtualConsole: console,
    beforeParse(w) {
      w.TextEncoder = TextEncoder; w.TextDecoder = TextDecoder;
      if (fetcher) w.fetch = fetcher;
      if (owner) w.localStorage.setItem("keraba.cloud-owner.v1", owner);
      for(const [mode,inputs] of Object.entries(saved)) w.localStorage.setItem('keraba_last_'+mode+'_v1',JSON.stringify(inputs));
      w.HTMLDialogElement.prototype.showModal = function () { this.setAttribute("open",""); };
      w.HTMLDialogElement.prototype.close = function () { this.removeAttribute("open"); };
      w.localStorage.setItem("bolt-proof", "keep");
      w.localStorage.setItem("kebiki-line.input.v1", "keep");
      if (blocked) Object.defineProperty(w, "localStorage", { get() { throw new Error("保存不可"); } });
    },
  });
  for (const file of ["cloud-store.js", "cloud-ui.js"]) dom.window.eval(fs.readFileSync(path.join(__dirname, "../apps/keraba/", file), "utf8"));
  t.after(() => { assert.deepEqual(errors, []); dom.window.close(); });
  const w = dom.window, get = (id) => w.document.getElementById(id);
  return {
    w, get,
    doc: () => JSON.parse(w.eval("JSON.stringify(createProjectDocument())")),
    open(doc) { w.openProjectText(JSON.stringify(doc), "検証用.json"); },
    svg: () => [get("sheet").innerHTML, get("sheetOrd").innerHTML],
    change(id, value) {
      const el = get(id);
      if (el.type === "checkbox") el.checked = value; else el.value = value;
      el.dispatchEvent(new w.Event("input", { bubbles: true }));
    },
  };
}

test('タルキックⅡの画像条件表2枚・全378セルを、適用外の欄まで照合する',t=>{
  const a=keraba(t),p={...a.w.getParams(),dTarukick:true};
  // 公式画像01（A30 mm）・03（A0 mm）を左から0～10寸、0.5寸刻みで転記した照合値。
  // タルキックSの画像02・04とは区別する。ハイフンは元表の「適用外」。
  const expected={present:{
    45:'105 105 105 105 105 105 105 105 105 105 105 105 105 105 105 105 120 120 120 120 120',
    55:'105 105 105 105 105 105 105 105 120 120 120 120 120 120 120 135 135 135 135 135 150',
    60:'105 105 105 105 120 120 120 120 120 120 120 120 120 135 135 135 135 150 150 150 150',
    75:'120 120 120 135 135 135 135 135 135 135 135 135 150 150 165 165 165 165 - - -',
    90:'135 135 135 150 150 150 150 150 150 150 150 165 165 165 165 185 185 - - - -',
    105:'150 150 165 165 165 165 165 165 165 185 185 185 185 200 200 - - - - - -',
    120:'165 165 185 185 185 185 185 185 185 200 200 200 - - - - - - - - -',
    140:'185 185 200 200 200 200 200 200 - - - - - - - - - - - - -',
    150:'200 200 200 200 - - - - - - - - - - - - - - - - -'
  },none:{
    45:'105 105 105 105 105 105 105 105 120 120 120 120 120 135 135 135 - - - - -',
    55:'105 105 105 105 120 120 120 120 120 135 135 135 135 150 150 - - - - - -',
    60:'105 120 120 120 120 120 120 135 135 135 135 150 150 150 - - - - - - -',
    75:'120 135 135 135 135 135 135 150 150 150 165 165 165 - - - - - - - -',
    90:'135 150 150 150 150 150 150 165 165 165 185 - - - - - - - - - -',
    105:'150 165 165 165 165 165 185 185 185 185 - - - - - - - - - - -',
    120:'165 185 185 185 185 185 185 200 200 200 - - - - - - - - - - -',
    140:'185 200 200 200 200 200 - - - - - - - - - - - - - - -',
    150:'200 200 200 - - - - - - - - - - - - - - - - - -'
  }};
  let cells=0;
  for(const [tarukickEaves,rows]of Object.entries(expected))for(const [height,row]of Object.entries(rows)){
    const values=row.split(' ');assert.equal(values.length,21);
    for(const [index,value]of values.entries()){
      const result=a.w.selectTarukick({...p,tarukickEaves,hTaruki:Number(height),pitch:index/2});
      const context=tarukickEaves+'/'+height+'/'+index/2;
      const code=value==='-'?null:(Number(value)<=165?'TK5-':'TK6-')+value+'Ⅱ';
      assert.equal(result.code,code,context);
      assert.equal(result.status,value==='-'?'check':'reference',context);
      if(value==='-')assert.match(result.label,/適用外/);
      cells++;
    }
  }
  assert.equal(cells,378);
});

test('提示条件の60 mm・1寸・軒なしは120を参照し、表の前提を入力側へ明示する',t=>{
  const a=keraba(t),p={...a.w.getParams(),dTarukick:true,hTaruki:60,pitch:1,moyaSize:105,notchRef:22.5};
  for(const notchType of ['standard','centerNotch','techno'])for(const roofMode of ['normal','tile'])for(const total of [300,1000]){
    const result=a.w.selectTarukick({...p,notchType,roofMode,total,tarukickEaves:'none'});
    assert.equal(result.status,'reference');assert.equal(result.code,'TK5-120Ⅱ');
    assert.match(result.detail,/A寸法0 mm.*欠きなし.*縁端20 mm/);assert.match(result.detail,/欠き込みの補正はしていません/);
    assert.equal(a.w.selectTarukick({...p,notchType,roofMode,total,tarukickEaves:'present'}).code,'TK5-105Ⅱ');
  }
  const highPitch=a.w.selectTarukick({...p,pitch:4,tarukickEaves:'none'});
  assert.equal(highPitch.code,'TK5-135Ⅱ');
  assert.equal(a.w.selectTarukick({...p,pitch:4,tarukickEaves:'present'}).code,'TK5-120Ⅱ');
});

test('条件表にない中間値や範囲外を丸めず、未入力・適用外を品番と区別する',t=>{
  const a=keraba(t),p={...a.w.getParams(),dTarukick:true,tarukickEaves:'none',hTaruki:60,pitch:1};
  for(const hTaruki of [null,0,-1,NaN,Infinity]){
    const result=a.w.selectTarukick({...p,hTaruki});assert.equal(result.status,'pending');assert.equal(result.code,null);
  }
  for(const tarukickEaves of ['',null,'unknown'])assert.equal(a.w.selectTarukick({...p,tarukickEaves}).status,'pending');
  for(const pitch of [null,-1,NaN,Infinity])assert.equal(a.w.selectTarukick({...p,pitch}).status,'pending');
  for(const change of [{hTaruki:60.00001},{hTaruki:44},{hTaruki:155},{pitch:1.33},{pitch:0.500000001},{pitch:10.00001}]){
    const result=a.w.selectTarukick({...p,...change});assert.equal(result.code,null);assert.equal(result.status,'check');
    assert.match(result.detail,/記載がありません/);
  }
  const outside=a.w.selectTarukick({...p,pitch:7});assert.equal(outside.code,null);assert.match(outside.label,/適用外/);
  assert.equal(a.w.selectTarukick({...p,pitch:6.5}).code,'TK5-150Ⅱ');
  assert.equal(a.w.selectTarukick({...p,dTarukick:false,dTarukickScrew:false}),null);
});

test('軒のプルダウンを反映し、図面最下段は品番だけを表示して説明は入力側に置く',t=>{
  const a=keraba(t),group=()=>a.get('sheet').querySelector('[aria-label="タルキックⅡ選定結果"]');
  assert.equal(a.get('tarukickA'),null);assert.equal(a.get('tarukickEaves').tagName,'SELECT');
  assert.deepEqual([...a.get('tarukickEaves').options].map(option=>option.textContent),['未選択','軒あり','軒なし']);
  assert.match(a.get('tarukickEavesHint').textContent,/30 mm以上.*軒あり.*30 mm未満.*軒なし/);
  assert.equal(group(),null);
  a.change('tarukickEaves','present');a.change('hTaruki','60');a.change('pitch','1');
  assert.equal(group().getAttribute('data-status'),'reference');assert.equal(group().textContent.trim(),'タルキックⅡ：TK5-105Ⅱ');
  const texts=[...group().querySelectorAll('text')];
  assert.equal(texts.length,1);assert.equal(Number(texts[0].getAttribute('y')),201);
  assert.ok(!group().textContent.match(/垂木成|A寸法|から施工|140 mm|30 mm/));
  assert.equal(group().parentElement.lastElementChild,group());
  assert.match(a.get('tarukickStatus').textContent,/TK5-105Ⅱ.*垂木成 60 mm.*軒あり/);
  assert.ok(a.get('tarukickSource').href.endsWith('/tk-size-gr-01-md.jpg'));
  a.change('tarukickEaves','none');assert.equal(group().getAttribute('data-status'),'reference');
  assert.match(group().textContent,/TK5-120Ⅱ/);assert.equal(a.get('btnPrintDwg').disabled,false);
  assert.ok(a.get('tarukickSource').href.endsWith('/tk-size-gr-03-md.jpg'));
  a.change('dTarukick',false);assert.equal(group(),null);assert.equal(a.get('tarukickEaves').disabled,false);
  assert.equal(a.get('tarukickEaves').value,'none');
  a.change('dTarukick',true);assert.equal(group().getAttribute('data-status'),'reference');
  assert.equal(a.get('tarukickEaves').disabled,false);
  a.change('pitch','4');assert.match(group().textContent,/TK5-135Ⅱ/);
  a.change('hTaruki','75');assert.match(group().textContent,/TK5-150Ⅱ/);
  a.change('pitch','7');assert.match(group().textContent,/適用外/);
});

test('ビスと品番を別々に切り替え、両方を消しても軒の選択を操作できる',t=>{
  const a=keraba(t),screw=()=>a.get('sheet').querySelector('[data-tarukick-screw]');
  a.change('hTaruki','60');a.change('pitch','1');a.change('tarukickEaves','none');
  assert.equal(a.get('dTarukickScrew').checked,true);
  for(const label of [true,false])for(const illustration of [true,false]){
    a.change('dTarukick',label);a.change('dTarukickScrew',illustration);
    assert.equal(!!a.get('sheet').querySelector('[aria-label="タルキックⅡ選定結果"]'),label);
    assert.equal(!!screw(),illustration);
    assert.equal(a.get('tarukickEaves').disabled,false);
    assert.equal(a.get('tarukickEaves').value,'none');
    assert.equal(a.get('btnPrintDwg').disabled,false);
  }
  a.change('dTarukickScrew',true);assert.equal(screw().dataset.length,'120');
  assert.match(a.get('tarukickStatus').textContent,/TK5-120Ⅱ/);
  for(const [field,value]of [['pitch','1.33'],['pitch','7'],['hTaruki','61'],['tarukickEaves','']]){
    a.change(field,value);assert.equal(screw(),null);
    assert.equal(a.get('btnPrintDwg').disabled,false);
  }
});

test('軒が未選択の図面・PDFにはタルキックも案内文も出さず、軒を選ぶと表示を開始する',t=>{
  for(const mode of ['normal','tile']){
    const a=keraba(t);if(mode==='tile')a.get('tabTile').click();
    const label=()=>a.get('sheet').querySelector('[aria-label="タルキックⅡ選定結果"]');
    const screw=()=>a.get('sheet').querySelector('[data-tarukick-screw]');
    assert.equal(a.get('tarukickEaves').value,'');assert.equal(a.get('tarukickEaves').disabled,false);
    assert.equal(a.get('dTarukick').disabled,true);assert.equal(a.get('dTarukickScrew').disabled,true);
    assert.equal(label(),null);assert.equal(screw(),null);assert.ok(!a.get('sheet').textContent.includes('タルキック'));
    assert.ok(!a.w.renderSVG(a.w.getParams()).includes('タルキックⅡ'));
    a.change('hTaruki','60');a.change('pitch','1');
    a.change('dTarukick',false);a.change('dTarukickScrew',false);
    a.change('tarukickEaves','none');
    assert.equal(a.get('dTarukick').disabled,false);assert.equal(a.get('dTarukickScrew').disabled,false);
    assert.equal(a.get('dTarukick').checked,true);assert.equal(a.get('dTarukickScrew').checked,true);
    assert.match(label().textContent,/TK5-120Ⅱ/);assert.equal(screw().dataset.length,'120');
    a.change('dTarukick',false);a.change('dTarukickScrew',false);
    a.change('tarukickEaves','present');assert.equal(label(),null);assert.equal(screw(),null);
    // inputに続くchangeや、他の数値変更でも手動OFFを解除しない。
    a.get('tarukickEaves').dispatchEvent(new a.w.Event('change',{bubbles:true}));
    a.change('pitch','2');assert.equal(label(),null);assert.equal(screw(),null);
    a.change('tarukickEaves','');assert.equal(label(),null);assert.equal(screw(),null);
    a.change('tarukickEaves','present');assert.ok(label());assert.ok(screw());
  }
});

test('選択後にOFFで保存したタルキックは再読込・クラウド読込で勝手にONにしない',async t=>{
  const remote=cloud(),a=keraba(t,{fetcher:remote.fetcher});
  a.change('tarukickEaves','none');a.change('dTarukick',false);a.change('dTarukickScrew',false);
  const doc=a.doc();
  a.get('btnSaveProject').click();a.get('projectSaveName').value='表示OFF確認';await submit(a,'projectSaveForm');
  const loaded=keraba(t,{saved:{normal:doc.inputs}}),opened=keraba(t,{fetcher:remote.fetcher});
  await openCloud(opened,'表示OFF確認');
  for(const app of [loaded,opened]){
    assert.equal(app.get('tarukickEaves').value,'none');assert.equal(app.get('tarukickEaves').disabled,false);
    assert.equal(app.get('dTarukick').checked,false);assert.equal(app.get('dTarukickScrew').checked,false);
    assert.ok(!app.get('sheet').textContent.includes('タルキックⅡ'));
    assert.equal(app.get('sheet').querySelector('[data-tarukick-screw]'),null);
  }
});

test('ビスは垂木天から直角に選定長で描き、105 mmのカットを越す15 mmも省略しない',t=>{
  const a=keraba(t),p={...a.w.getParams(),name:'',pitch:1,hTaruki:60,moyaSize:105,notchRef:22.5,
    notchType:'standard',wHafu:105,fixHafu:true,tHafu:30,tHana:30,tNoji:12,ovShimo:30,ovKami:0,
    hanaShimo:'kane',hanaKami:'none',tarukickEaves:'none'};
  const g=a.w.geometry(p),svg=a.w.document.createElement('div');svg.innerHTML=a.w.renderSVG(p);
  const screw=svg.querySelector('[data-tarukick-screw]'),tip=screw.querySelector('[data-screw-tip]');
  assert.equal(g.dimMoya.toFixed(1),'48.2');assert.equal(g.dimMoyaShort.toFixed(1),'37.7');
  assert.equal(screw.dataset.length,'120');assert.equal(screw.dataset.diameter,'5.5');
  assert.equal(screw.dataset.threadLength,'40');assert.match(tip.getAttribute('d'),/L 0 120 /);
  const selection=a.w.selectTarukick(p),s=a.w.tarukickScrewGeometry(p,g,selection);
  assert.equal(s.headY,g.lnD(s.headX));
  const tipX=s.headX+120*g.sin,tipY=s.headY+120*g.cos;
  assert.ok(Math.abs((tipY-g.lnCut(tipX))*g.cos-15)<1e-8);
  const [xx,xy,yx,yy]=screw.getAttribute('transform').match(/matrix\(([^)]+)\)/)[1].split(' ').map(Number);
  assert.ok(Math.abs(xx*yx+xy*yy)<.0001);
  assert.ok(Math.abs(yx/yy-g.tan)<.0001);
  assert.ok(svg.querySelector('linearGradient#tk-screw-metal'));
});

test('全7品番の長さ・径を図へ反映し、小さい母屋や縦用紙でもビスが用紙内に収まる',t=>{
  const a=keraba(t);
  const cases=[[60,1,'present',105,5.5],[60,1,'none',120,5.5],[60,4,'none',135,5.5],
    [60,6,'none',150,5.5],[90,6,'present',165,5.5],[90,8,'present',185,6],[105,7,'present',200,6]];
  for(const [hTaruki,pitch,tarukickEaves,length,diameter]of cases)for(const moyaSize of [1,105,300])for(const orient of ['landscape','portrait']){
    const p={...a.w.getParams(),hTaruki,pitch,tarukickEaves,moyaSize,orient},g=a.w.geometry(p);
    const svg=a.w.document.createElement('div');svg.innerHTML=a.w.renderSVG(p);
    const s=svg.querySelector('[data-tarukick-screw]');assert.equal(Number(s.dataset.length),length);
    assert.equal(Number(s.dataset.diameter),diameter);assert.equal(Number(s.dataset.threadLength),40);
    assert.match(s.querySelector('[data-screw-tip]').getAttribute('d'),new RegExp('L 0 '+length+' '));
    const [xx,xy,yx,yy,ox,oy]=s.getAttribute('transform').match(/matrix\(([^)]+)\)/)[1].split(' ').map(Number);
    assert.ok(Math.abs(Math.hypot(xx,xy)-Math.hypot(yx,yy))<.0001);
    // 頭の両端と先端を実際のSVG変換で用紙座標へ戻して照合する。
    for(const [x,y]of [[-7,0],[7,0],[0,length+.5]]){
      const px=ox+x*xx+y*yx,py=oy+x*xy+y*yy;
      const [paperX,paperY]=orient==='portrait'?[210-py,px]:[px,py];
      assert.ok(paperX>=0&&paperX<=(orient==='portrait'?210:297));
      assert.ok(paperY>=0&&paperY<=(orient==='portrait'?297:210));
    }
    assert.ok(Number.isFinite(g.dimMoya));
  }
});

test('ビスだけを消しても従来の部材・寸法を維持し、PDF用SVGと同じ図を表示する',t=>{
  const a=keraba(t);a.change('hTaruki','60');a.change('pitch','1');a.change('tarukickEaves','none');
  const withScrew=a.get('sheet').firstElementChild.cloneNode(true);
  withScrew.querySelector('[data-tarukick-screw]').remove();
  a.change('dTarukickScrew',false);
  assert.equal(withScrew.outerHTML.replace(/\s+/g,' '),a.get('sheet').firstElementChild.outerHTML.replace(/\s+/g,' '));
  a.change('dTarukickScrew',true);
  const rendered=a.w.document.createElement('div');rendered.innerHTML=a.w.renderSVG(a.w.getParams());
  assert.equal(a.get('sheet').innerHTML,rendered.innerHTML);
  const printed=[];a.w.requestAnimationFrame=callback=>callback(0);
  a.w.print=()=>printed.push({mode:a.w.document.body.classList.contains('p-dwg'),
    length:a.get('sheet').querySelector('[data-tarukick-screw]')?.dataset.length||null});
  a.get('btnPrintDwg').click();a.change('dTarukickScrew',false);a.get('btnPrintDwg').click();
  assert.deepEqual(printed,[{mode:true,length:'120'},{mode:true,length:null}]);
});

test('タルキックの有無と条件は注文書の図・寸法・行を一切変えない',t=>{
  const a=keraba(t);
  for(const roofMode of ['normal','tile']){
    if(roofMode==='tile')a.get('tabTile').click();
    const order=a.get('sheetOrd').innerHTML;
    for(const tarukickEaves of ['present','none','']){
      a.change('tarukickEaves',tarukickEaves);assert.equal(a.get('sheetOrd').innerHTML,order);
    }
    a.change('dTarukick',false);assert.equal(a.get('sheetOrd').innerHTML,order);
    a.change('dTarukickScrew',false);assert.equal(a.get('sheetOrd').innerHTML,order);
    a.change('dTarukickScrew',true);assert.equal(a.get('sheetOrd').innerHTML,order);
    assert.ok(!order.includes('タルキック'));
    a.change('dTarukick',true);
  }
});

test('瓦の3種類のライン名は個別に消せ、▼も消して基準線と注文書を維持する',t=>{
  const a=keraba(t);
  const params={...a.w.getParams(),roofMode:'tile',pitch:2.5,hafu:'on',hanaShimo:'tatsu',hanaKami:'tatsu',tileHanaSOffset:40,tileHanaKOffset:50};
  const fields=['dHafuLineLabel','dHanaSLineLabel','dHanaKLineLabel'];
  const labels=['破風板ライン','水下鼻隠しライン','水上鼻隠しライン'];
  const render=p=>{const el=a.w.document.createElement('div');el.innerHTML=a.w.renderSVG(p);return el;};
  const lines=el=>[...el.querySelectorAll('line[stroke-dasharray="2.2 1.5"]')].map(line=>line.outerHTML);
  const baseline=lines(render(params)),order=a.w.renderOrderSVG(params);
  assert.ok(baseline.length>=3);
  for(let mask=0;mask<8;mask++){
    const p={...params,...Object.fromEntries(fields.map((field,i)=>[field,!!(mask&(1<<i))]))};
    const svg=render(p);
    for(let i=0;i<3;i++){
      const label=svg.querySelector('[data-guide-label="'+labels[i]+'"]');
      assert.equal(!!label,!!(mask&(1<<i)));
      if(label){assert.ok(label.querySelector('polygon'));assert.equal(label.querySelector('text').textContent,labels[i]);}
    }
    assert.deepEqual(lines(svg),baseline);
    assert.equal(a.w.renderOrderSVG(p),order);
  }
  const normal=render({...params,roofMode:'normal'});assert.equal(normal.querySelector('[data-guide-label]'),null);
  // 水上・水下の条件が同じ場合、一方だけONならその側の名称で表示する。
  for(const [s,k,label]of [[true,true,'鼻隠しライン'],[true,false,'水下鼻隠しライン'],[false,true,'水上鼻隠しライン'],[false,false,null]]){
    const svg=render({...params,tileHanaKOffset:40,dHafuLineLabel:false,dHanaSLineLabel:s,dHanaKLineLabel:k});
    assert.deepEqual([...svg.querySelectorAll('[data-guide-label]')].map(el=>el.dataset.guideLabel),label?[label]:[]);
    assert.deepEqual(lines(svg),lines(render({...params,tileHanaKOffset:40})));
  }
});

test('ライン名のOFFを瓦の保存・復元・クラウド・PDFへ引き継ぎ、通常の設定と分ける',async t=>{
  const remote=cloud(),a=keraba(t,{fetcher:remote.fetcher});
  const normal=a.doc().inputs;a.get('tabTile').click();
  for(const [id,value]of Object.entries({pitch:'2.5',hafu:'on',hanaShimo:'tatsu',hanaKami:'tatsu',tileHanaKOffset:'50'}))a.change(id,value);
  a.change('dHafuLineLabel',false);a.change('dHanaSLineLabel',false);
  const doc=a.doc(),svg=a.svg();
  assert.equal(a.get('sheet').querySelector('[data-guide-label="破風板ライン"]'),null);
  assert.ok(a.get('sheet').querySelector('[data-guide-label="水上鼻隠しライン"]'));
  a.get('tabNormal').click();assert.deepEqual(a.doc().inputs,normal);
  a.get('tabTile').click();assert.deepEqual(a.doc().inputs,doc.inputs);
  const restored=keraba(t,{saved:{tile:doc.inputs}});restored.get('tabTile').click();assert.deepEqual(restored.svg(),svg);
  const imported=keraba(t);imported.open(doc);assert.deepEqual(imported.svg(),svg);
  a.get('btnSaveProject').click();a.get('projectSaveName').value='ライン表示確認';await submit(a,'projectSaveForm');
  const loaded=keraba(t,{fetcher:remote.fetcher});await openCloud(loaded,'ライン表示確認');assert.deepEqual(loaded.svg(),svg);
  const printed=[];a.w.requestAnimationFrame=fn=>fn(0);a.w.print=()=>printed.push(a.get('sheet').innerHTML);
  a.get('ackWarning').checked=true;a.get('ackWarning').dispatchEvent(new a.w.Event('change',{bubbles:true}));
  a.get('btnPrintDwg').click();assert.deepEqual(printed,[svg[0]]);
});

test('ライン名設定のない旧保存は3種類とも表示し、不正な型は元の入力を保って拒否する',t=>{
  const a=keraba(t);a.get('tabTile').click();const old=a.doc();
  const fields=['dHafuLineLabel','dHanaSLineLabel','dHanaKLineLabel'];
  for(const key of fields)delete old.inputs[key];
  const before=JSON.stringify(old);a.open(old);
  for(const key of fields)assert.equal(a.get(key).checked,true);
  assert.equal(JSON.stringify(old),before);
  const local=keraba(t,{saved:{tile:old.inputs}});local.get('tabTile').click();
  for(const key of fields)assert.equal(local.get(key).checked,true);
  for(const key of fields){
    const unchanged=a.doc().inputs;
    assert.throws(()=>a.open({...old,inputs:{...old.inputs,[key]:'false'}}));
    assert.deepEqual(a.doc().inputs,unchanged);
  }
});

test('以前の水平距離を30 mmで軒あり・軒なしへ移し、不明は未選択として保存を読む',t=>{
  const a=keraba(t),doc=a.doc();delete doc.inputs.dTarukick;delete doc.inputs.dTarukickScrew;delete doc.inputs.tarukickEaves;
  const original=JSON.stringify(doc),p=a.w.parseProjectDocument(original);
  assert.equal(p.inputs.dTarukick,true);assert.equal(p.inputs.tarukickEaves,'');assert.equal(JSON.stringify(doc),original);
  assert.equal(p.inputs.dTarukickScrew,true);
  const b=keraba(t,{saved:{normal:doc.inputs}});assert.equal(b.get('dTarukick').checked,true);
  assert.equal(b.get('dTarukickScrew').checked,true);
  assert.ok(!b.get('sheet').textContent.includes('タルキックⅡ'));
  b.open(doc);assert.equal(b.get('tarukickEaves').value,'');
  for(const [tarukickA,expected]of [[null,''],[-1,''],[0,'none'],[29.999999,'none'],[30,'present'],[139.999,'present'],[140,'present'],[455,'present']]){
    const legacy={...doc,inputs:{...doc.inputs,tarukickA}},before=JSON.stringify(legacy);
    const migrated=a.w.parseProjectDocument(before);
    assert.equal(migrated.inputs.tarukickEaves,expected);
    assert.equal(Object.hasOwn(migrated.inputs,'tarukickA'),false);assert.equal(JSON.stringify(legacy),before);
    const loaded=keraba(t,{saved:{normal:legacy.inputs}});assert.equal(loaded.get('tarukickEaves').value,expected);
    b.open(legacy);assert.equal(b.get('tarukickEaves').value,expected);
  }
  for(const inputs of [{...p.inputs,dTarukick:'true'},{...p.inputs,dTarukickScrew:'true'},{...p.inputs,tarukickEaves:'unknown'},{...p.inputs,tarukickEaves:true},{...doc.inputs,tarukickA:'455'}])
    assert.throws(()=>a.open({...doc,inputs}));
  const missing={...doc.inputs};delete missing.pitch;assert.throws(()=>a.open({...doc,inputs:missing}));
});

test('通常と瓦でタルキックの表示と軒の選択を独立して保存し、クラウドから再現できる',async t=>{
  const remote=cloud(),a=keraba(t,{fetcher:remote.fetcher});
  a.change('tarukickEaves','none');a.change('dTarukick',false);a.change('dTarukickScrew',false);
  const normal=a.doc();
  a.get('tabTile').click();assert.equal(a.get('dTarukick').checked,true);assert.equal(a.get('tarukickEaves').value,'');
  assert.equal(a.get('dTarukickScrew').checked,true);
  a.change('tarukickEaves','present');a.change('hTaruki','90');
  const tile=a.doc(),tileSVG=a.svg();
  a.get('btnSaveProject').click();a.get('projectSaveName').value='ビス表示確認';await submit(a,'projectSaveForm');
  const restored=keraba(t,{fetcher:remote.fetcher});await openCloud(restored,'ビス表示確認');
  assert.equal(restored.get('tarukickEaves').value,'present');assert.equal(restored.get('dTarukick').checked,true);
  assert.equal(restored.get('dTarukickScrew').checked,true);
  assert.deepEqual(restored.svg(),tileSVG);
  a.get('tabNormal').click();assert.deepEqual(a.doc().inputs,normal.inputs);
  a.get('tabTile').click();assert.deepEqual(a.doc().inputs,tile.inputs);
  const imported=keraba(t);imported.open(normal);assert.equal(imported.get('dTarukick').checked,false);
  assert.equal(imported.get('dTarukickScrew').checked,false);
  imported.open(tile);assert.deepEqual(imported.svg(),tileSVG);
});

test('クラウドの旧距離データも軒の選択へ引き継ぎ、読み込みだけで保存元を書き換えない',async t=>{
  const remote=cloud(),a=keraba(t),legacy=a.doc();
  delete legacy.inputs.tarukickEaves;delete legacy.inputs.dTarukickScrew;legacy.inputs.tarukickA=455;
  remote.put('軒の移行確認',legacy);
  const before=remote.file('軒の移行確認').text;
  const loaded=keraba(t,{fetcher:remote.fetcher});await openCloud(loaded,'軒の移行確認');
  assert.equal(loaded.get('tarukickEaves').value,'present');
  assert.equal(loaded.get('dTarukickScrew').checked,true);
  assert.equal(Object.hasOwn(loaded.doc().inputs,'tarukickA'),false);
  assert.equal(remote.file('軒の移行確認').text,before);
  const group=loaded.get('sheet').querySelector('g[data-status]');
  assert.equal(group.querySelectorAll('text').length,1);assert.ok(!group.textContent.includes('455'));
});

test('リセットではタルキックの表示設定を保ち、軒の選択を未選択へ戻す',t=>{
  for(const display of [true,false])for(const screw of [true,false]){
    const a=keraba(t);a.change('tarukickEaves','present');a.change('dTarukick',display);
    a.change('dTarukickScrew',screw);
    a.get('btnReset').click();a.get('projectResetConfirm').click();
    assert.equal(a.get('tarukickEaves').value,'');assert.equal(a.get('dTarukick').checked,display);
    assert.equal(a.get('dTarukickScrew').checked,screw);
    assert.match(a.get('sheet').textContent,/必要な寸法/);
    assert.equal(a.get('sheet').querySelector('[aria-label="タルキックⅡ選定結果"]'),null);
    assert.ok(!a.get('tarukickStatus').textContent.match(/TK[56]-/));
  }
});

test('上部・下部・上下カットの形と寸法線は実際の辺に一致する', t => {
  const a=keraba(t), near=(actual,expected)=>assert.ok(Math.abs(actual-expected)<1e-8,`${actual} != ${expected}`);
  for(const roofMode of ['normal','tile']) for(const mode of ['cut1','cutBottom','cut2']){
    const p=Object.assign(a.w.eval('getParams()'),{roofMode,pitch:4,tHana:30,hanaShimo:mode,hanaKami:mode,
      fixHanaShimo:true,fixHanaKami:true,hHanaShimoOrder:175,hHanaKamiOrder:175});
    const g=a.w.geometry(p);
    for(const b of [g.bS,g.bK]){
      const [tl,tr,br,bl]=b.poly;
      near(tr[1]-tl[1],mode==='cutBottom'?0:-12);
      near(br[1]-bl[1],mode==='cut1'?0:-12);
      near(bl[1]-tl[1],mode==='cutBottom'?175:163);
      near(br[1]-tr[1],mode==='cut1'?175:163);
      near(b.full[1][1]-b.full[0][1],175);
      near(b.short[1][1]-b.short[0][1],163);
      near(b.gap[1][1]-b.gap[0][1],12);
      assert.ok([[tl,bl],[tr,br]].some(pair=>JSON.stringify(pair)===JSON.stringify(b.short)));
      if(mode!=='cut2')assert.ok([[tl,bl],[tr,br]].some(pair=>JSON.stringify(pair)===JSON.stringify(b.full)));
      const cutYs=(mode==='cutBottom'?[bl,br]:[tl,tr]).map(pt=>pt[1]);
      near(b.gap[0][1],Math.min(...cutYs));near(b.gap[1][1],Math.max(...cutYs));
    }
    const svg=JSDOM.fragment(a.w.renderSVG(p));
    for(const side of ['水下','水上']){
      const labels=[...svg.querySelector(`g[aria-label="${side}鼻隠し寸法"]`).querySelectorAll('text')];
      assert.deepEqual(labels.map(el=>el.textContent),['163','175','12']);
      const xs=labels.slice(0,2).map(el=>Number(el.getAttribute('transform').match(/translate\(([-\d.]+)/)[1]));
      assert.ok(Math.abs(xs[0]-xs[1])>10,'長辺・短辺の寸法値の間隔を確保する');
    }
    const rows=a.w.orderRows(p,g);
    const cuts=mode==='cut2'?rows.p1:rows.p2;
    assert.equal(cuts.length,2);
    for(const row of cuts){assert.equal(row.B,175);assert.equal(row.C,12);assert.equal(row.D,163);assert.equal(row.B,row.C+row.D);}
  }
});

test('下部のみの自動成と逆算は上下カットの勾配落ちを加えず、瓦の内外寸も実際の天端に合う', t => {
  const a=keraba(t), near=(x,y)=>assert.ok(Math.abs(x-y)<1e-8,`${x} != ${y}`);
  for(const roofMode of ['normal','tile']) for(const pitch of [1.33,4,12]) for(const side of ['inner','outer']) for(const dir of ['vertical','perpendicular']){
    const p=Object.assign(a.w.eval('getParams()'),{roofMode,pitch,hanaShimo:'cutBottom',hanaKami:'cutBottom',fixHafu:true,
      fixHanaShimo:false,fixHanaKami:false,tileHanaSSide:side,tileHanaKSide:side,tileHanaSDir:dir,tileHanaKDir:dir});
    const g=a.w.geometry(p);
    for(const [b,offset]of [[g.bS,g.offsets.shimo],[g.bK,g.offsets.kami]]){
      for(const pt of [b.poly[2],b.poly[3]])near(pt[1],g.lnA(pt[0]));
      const x=side==='inner'?b.innerX:b.outerX;
      if(roofMode==='tile')near(b.poly[0][1],offset.guideLine(x));
    }
  }
  const p=Object.assign(a.w.eval('getParams()'),{hanaShimo:'cutBottom',hanaKami:'none',pitch:4,fixHafu:false,
    fixHanaShimo:true,hHanaShimoOrder:175});
  const g=a.w.geometry(p);
  near(g.wHafu,175/Math.sqrt(1+0.4**2));near(g.faceAutoS,175);
});

test('下部のみを通常・瓦で保存復元でき、発注書も一方加工の図と寸法になる', async t => {
  const remote=cloud();
  for(const mode of ['normal','tile']){
    const a=keraba(t,{fetcher:remote.fetcher});
    if(mode==='tile')a.get('tabTile').click();
    for(const key of ['hanaShimo','hanaKami'])a.change(key,'cutBottom');
    assert.match(a.get('sheetOrd').textContent,/②　下部のみ勾配加工/);
    const doc=a.doc(),svg=a.svg();
    const restored=keraba(t,{saved:{[mode]:doc.inputs}});
    if(mode==='tile')restored.get('tabTile').click();
    assert.deepEqual(restored.svg(),svg);
    const imported=keraba(t);imported.open(doc);assert.deepEqual(imported.svg(),svg);
    a.get('btnSaveProject').click();a.get('projectSaveName').value='下部加工確認_'+mode;await submit(a,'projectSaveForm');
    const loaded=keraba(t,{fetcher:remote.fetcher});await openCloud(loaded,'下部加工確認_'+mode);
    assert.deepEqual(loaded.svg(),svg);
    a.change('hanaKami','cut1');
    const order=a.get('sheetOrd').textContent;
    assert.match(order,/上部のみ/);assert.match(order,/下部のみ/);
  }
});

test('合板の出は鼻隠しの天端位置によらず垂木先端から測り、0なら先端で止まる',t=>{
  const a=keraba(t),near=(x,y)=>assert.ok(Math.abs(x-y)<1e-8,`${x} != ${y}`);
  for(const roofMode of ['normal','tile']) for(const mode of ['kane','tatsu','cut1','cutBottom','cut2','none'])
  for(const pitch of [1.33,4]) for(const dir of ['vertical','perpendicular']) for(const out of [-25,0,67]){
    const p=Object.assign(a.w.eval('getParams()'),{roofMode,pitch,hanaShimo:mode,hanaKami:mode,
      tileHanaSRef:'noji',tileHanaKRef:'taruki',tileHanaSDir:dir,tileHanaKDir:dir,
      tileHanaSOffset:40,tileHanaKOffset:24,ovShimo:out,ovKami:out});
    const g=a.w.geometry(p);
    for(const [b,end]of [[g.bS,g.rafterS],[g.bK,g.rafterK]]){
      near(end.top[1],g.lnD(end.top[0]));near(end.bottom[1],g.lnB(end.bottom[0]));
      if(b.poly){
        const [top,bottom]=b.mode!=='kane' && b.innerX===b.poly[0][0]
          ? [b.poly[0],b.poly[3]] : [b.poly[1],b.poly[2]];
        const [x,y]=top, [xb,yb]=bottom;
        for(const pt of [end.top,end.bottom])near((pt[0]-x)*(yb-y)-(pt[1]-y)*(xb-x),0);
      }else near(end.top[0],b.outerX);
    }
    near((g.rafterS.top[0]-g.endLD[0])/g.cos,out);
    near((g.endRD[0]-g.rafterK.top[0])/g.cos,out);
    near(Math.hypot(g.endLC[0]-g.endLD[0],g.endLC[1]-g.endLD[1]),g.tNoji);
    near(Math.hypot(g.endRC[0]-g.endRD[0],g.endRC[1]-g.endRD[1]),g.tNoji);
    if(roofMode==='tile' && mode==='kane')assert.ok(g.rafterS.top[0]>g.bS.innerX+1);
  }
  const p=Object.assign(a.w.eval('getParams()'),{roofMode:'tile',hanaShimo:'kane',ovShimo:67});
  assert.ok(!/NaN|Infinity/.test(a.w.renderSVG(p)));
});

test('テクノ欠きは勾配・母屋寸法・通常の入力値によらず水下上角から鉛直10 mmになる',t=>{
  const a=keraba(t),near=(x,y)=>assert.ok(Math.abs(x-y)<1e-8,`${x} != ${y}`);
  for(const roofMode of ['normal','tile']) for(const pitch of [0.5,1.33,4,12]) for(const moyaSize of [90,105,120,180]){
    const p=Object.assign(a.w.eval('getParams()'),{roofMode,pitch,moyaSize,notchType:'techno',notchRef:null});
    const g=a.w.geometry(p);
    near(g.lnB(g.moya.xL)-g.moya.yT,10);
    near(g.dimMoya,g.lnCut(g.moya.xL)-g.moya.yT);
    near(g.dimMoyaShort,g.lnCut(g.moya.xR)-g.moya.yT);
    const other=a.w.geometry({...p,notchRef:43});near(other.moya.yT,g.moya.yT);
    const svg=JSDOM.fragment(a.w.renderSVG(p));
    const dimension=svg.querySelector('g[aria-label="テクノ欠き 鉛直10 mm"]');
    assert.equal(dimension.querySelector('text').textContent,'10');
    const points=[...dimension.querySelectorAll('circle')];
    assert.equal(points.length,2);assert.equal(points[0].getAttribute('cx'),points[1].getAttribute('cx'));
    assert.match(svg.textContent,/垂木欠き：テクノ（鉛直10 mm）/);
    assert.ok(!/NaN|Infinity/.test(a.w.renderSVG(p)));
  }
  const p=Object.assign(a.w.eval('getParams()'),{notchType:'techno',d225:false});
  assert.equal(JSDOM.fragment(a.w.renderSVG(p)).querySelector('g[aria-label="テクノ欠き 鉛直10 mm"]'),null);
});

test('標準22.5 mmと芯欠き0 mmは旧自由入力値に左右されず、図と母屋寸法に反映する',t=>{
  const a=keraba(t),near=(x,y)=>assert.ok(Math.abs(x-y)<1e-8,`${x} != ${y}`);
  for(const roofMode of ['normal','tile'])for(const pitch of [.5,1.33,4,12])for(const moyaSize of [90,105,120,180]){
    for(const [notchType,offset]of [['standard',22.5],['centerNotch',0]])for(const notchRef of [null,0,22.5,43]){
      const p={...a.w.getParams(),roofMode,pitch,moyaSize,notchType,notchRef},g=a.w.geometry(p);
      near(g.moya.xc-g.moya.xNotch,offset);near(g.moya.yT-g.lnB(g.moya.xc),offset*pitch/10);
      near(g.dimMoya,g.lnCut(g.moya.xL)-g.moya.yT);
      near(g.dimMoyaShort,g.lnCut(g.moya.xR)-g.moya.yT);
      assert.ok(!/NaN|Infinity/.test(a.w.renderSVG(p)));
    }
  }
});

test('垂木欠きは3択だけで数値を入力せず作図し、通常・瓦の保存・クラウドから復元できる',async t=>{
  const remote=cloud();
  for(const mode of ['normal','tile']){
    const a=keraba(t,{fetcher:remote.fetcher});if(mode==='tile')a.get('tabTile').click();
    assert.equal(a.get('notchType').value,'standard');assert.equal(a.get('notchRef').type,'hidden');
    assert.equal(a.get('notchCenterRow'),null);
    assert.deepEqual([...a.get('notchType').options].map(option=>option.textContent),['未選択','標準','芯欠き','テクノ']);
    for(const [type,value,hint]of [['standard',22.5,/22.5 mm/],['centerNotch',0,/0 mm/],['techno',null,/鉛直に10 mm/]]){
      a.change('notchType',type);
      assert.equal(a.get('drawingRequiredHint').hidden,true);assert.match(a.get('notchHint').textContent,hint);
      const doc=a.doc(),svg=a.svg();assert.equal(doc.inputs.notchRef,value);
      const loaded=keraba(t,{saved:{[mode]:doc.inputs}});if(mode==='tile')loaded.get('tabTile').click();
      assert.deepEqual(loaded.svg(),svg);assert.equal(loaded.doc().inputs.notchRef,value);
      const imported=keraba(t);imported.open(doc);assert.deepEqual(imported.svg(),svg);
      const name='欠き選択確認_'+mode+'_'+type;
      a.get('btnSaveProject').click();a.get('projectSaveName').value=name;await submit(a,'projectSaveForm');
      const b=keraba(t,{fetcher:remote.fetcher});await openCloud(b,name);
      assert.deepEqual(b.doc().inputs,doc.inputs);assert.deepEqual(b.svg(),svg);
    }
  }
});

test('旧22.5と0は対応する選択へ移し、その他の旧自由入力は保持して再選択を促す',t=>{
  const a=keraba(t),base=a.doc();
  for(const oldType of [undefined,'center'])for(const [notchRef,expected]of [[22.5,'standard'],[0,'centerNotch'],[24.5,''],[null,'']]){
    const doc=structuredClone(base);doc.inputs.notchRef=notchRef;
    if(oldType===undefined)delete doc.inputs.notchType;else doc.inputs.notchType=oldType;
    const original=JSON.stringify(doc),b=keraba(t);b.open(doc);
    assert.equal(b.get('notchType').value,expected);assert.equal(b.doc().inputs.notchRef,notchRef);
    assert.equal(JSON.stringify(doc),original);
    const saved=keraba(t,{saved:{normal:doc.inputs}});assert.deepEqual(saved.svg(),b.svg());
    if(!expected){
      assert.equal(b.get('notchType').classList.contains('required-missing'),true);
      assert.equal(b.get('btnPrintDwg').disabled,true);assert.match(b.get('sheet').textContent,/必要な寸法/);
      if(notchRef!==null)assert.match(b.get('notchHint').textContent,/24.5 mm.*選んで/);
      b.change('notchType','standard');assert.equal(b.doc().inputs.notchRef,22.5);
      assert.equal(b.get('btnPrintDwg').disabled,false);
    }
  }
  const broken=structuredClone(base);delete broken.inputs.notchRef;assert.throws(()=>a.open(broken));
  assert.throws(()=>a.open({...base,inputs:{...base.inputs,notchType:'unknown'}}));
});

test('水下カネと水上下部カットは同じ勾配直角オフセットで天端の勾配線へ揃う',t=>{
  const a=keraba(t),near=(x,y)=>assert.ok(Math.abs(x-y)<1e-8,`${x} != ${y}`);
  a.get('tabTile').click();
  for(const [key,value]of Object.entries({pitch:'1.5',tNoji:'9',hTaruki:'45',hanaShimo:'kane',hanaKami:'cutBottom',
    tileHafuOffset:'18',tileHanaShimoWidth:'27',
    tileHanaSRef:'noji',tileHanaSDir:'perpendicular',tileHanaSOffset:'35',
    tileHanaKRef:'noji',tileHanaKDir:'perpendicular',tileHanaKSide:'inner',tileHanaKOffset:'35',
    tileHanaShimoHeight:'175'}))a.change(key,value);
  const p=a.w.eval('getParams()'),g=a.w.geometry(p);
  near(g.bS.face,175);
  near((g.lnC(0)-g.offsets.shimo.guideLine(0))*g.cos,35);
  near(g.bK.poly[0][1],g.offsets.shimo.guideLine(g.bK.innerX));
  near(g.bK.poly[0][1],g.bK.poly[1][1]);
  near(g.bK.face,175*Math.sqrt(1+0.15**2));
  near(g.bK.faceShort,g.bK.face-4.05);
  near(g.bK.gap[1][1]-g.bK.gap[0][1],4.05);
  near(g.wHafu,158);
  assert.equal(a.get('drawingRequiredHint').hidden,true);
});

test('通常・瓦の勾配を丸めず表題へ表示し、勾配マークは横10に対する入力値を示す', t => {
  for (const mode of ['normal', 'tile']) {
    const a = keraba(t);
    if (mode === 'tile') a.get('tabTile').click();
    for (const pitch of ['0.1', '0.15', '1', '1.01', '1.3', '1.33', '1.333', '4.25', '11.99', '12']) {
      a.change('pitch', pitch);
      const value = Number(pitch), label = Number.isInteger(value) ? value.toFixed(1) : pitch;
      assert.equal(a.get('pitch').validity.stepMismatch, false);
      assert.equal(a.doc().inputs.pitch, value);
      const texts = [...a.get('sheet').querySelectorAll('text')].map(el => el.textContent);
      assert.ok(texts.some(text => text.endsWith(`屋根勾配：${label}寸`)), `${mode}: ${pitch}`);
      const mark = a.get('sheet').querySelector('g[aria-label^="屋根勾配 "]');
      assert.deepEqual([...mark.querySelectorAll('text')].map(el => el.textContent), ['10', label]);
      // 三角形の傾きと表示する寸勾配の比率が一致することも確認する。
      const [base, rise] = mark.querySelectorAll('line');
      const run = Number(base.getAttribute('x2')) - Number(base.getAttribute('x1'));
      const height = Number(rise.getAttribute('y2')) - Number(rise.getAttribute('y1'));
      assert.ok(Math.abs(height / run - value / 10) < 0.0002);
      assert.equal(a.w.eval('geometry(getParams()).tan'), value / 10);
    }
    a.change('pitch', '1.33');
    a.change('dSlope', false);
    assert.equal(a.get('sheet').querySelector('g[aria-label^="屋根勾配 "]'), null);
    assert.ok(a.get('sheet').textContent.includes('屋根勾配：1.33寸'));
  }
});

test('1.33寸は再起動とJSON読み込み後も入力・表題・勾配マークに同じ精度を保つ', t => {
  for (const mode of ['normal', 'tile']) {
    const a = keraba(t);
    if (mode === 'tile') a.get('tabTile').click();
    a.change('pitch', '1.33');
    const doc = a.doc(), svg = a.svg();
    const restored = keraba(t, {saved: {[mode]: doc.inputs}});
    if (mode === 'tile') restored.get('tabTile').click();
    assert.equal(restored.get('pitch').value, '1.33');
    assert.deepEqual(restored.svg(), svg);
    const imported = keraba(t);
    imported.open(doc);
    assert.equal(imported.get('pitch').value, '1.33');
    assert.deepEqual(imported.svg(), svg);
  }
});

test("通常・瓦を別PCへJSONで移し、入力と図・発注書の数値をそのまま復元する", (t) => {
  for (const mode of ["normal", "tile"]) {
    const source = keraba(t);
    if (mode === "tile") source.get("tabTile").click();
    source.change("name", "保存検証");
    source.change("pitch", "3.5");
    source.change("hTaruki", "75");
    source.change(mode === "tile" ? "tileHanaShimoHeight" : "normalHafuHeight", "182.5");
    source.change("dOverS", false);
    const doc = source.doc(), svg = source.svg();
    assert.equal(doc.roofMode, mode);
    assert.equal(doc.format, "keraba-project");
    assert.equal(doc.version, 1);
    assert.ok(!Object.hasOwn(doc, "result"));
    const target = keraba(t);
    target.get("ackWarning").checked = true;
    target.open(doc);
    assert.deepEqual(target.doc().inputs, doc.inputs);
    assert.deepEqual(target.svg(), svg);
    assert.equal(target.get(mode === "tile" ? "tabTile" : "tabNormal").getAttribute("aria-selected"), "true");
    assert.equal(target.get("ackWarning").checked, false);
    assert.equal(target.w.localStorage.getItem("bolt-proof"), "keep");
    assert.equal(target.w.localStorage.getItem("kebiki-line.input.v1"), "keep");
    assert.ok(!target.svg().join("").match(/NaN|Infinity/));
  }
});

test("途中入力の空欄と小数を勝手に埋めず、読み込み前の両モードへ戻せる", (t) => {
  const source = keraba(t);
  source.change("pitch", "");
  source.change("notchType", "centerNotch");
  const doc = source.doc();
  assert.equal(doc.inputs.pitch, null);
  const target = keraba(t);
  target.change("pitch", "2.5");
  const originalNormal = target.doc().inputs;
  target.get("tabTile").click();
  target.change("pitch", "6.5");
  const originalTile = target.doc().inputs;
  target.open(doc);
  assert.equal(target.get("pitch").value, "");
  assert.equal(target.get("notchType").value, "centerNotch");assert.equal(target.doc().inputs.notchRef,0);
  target.get("tabTile").click();
  assert.deepEqual(target.doc().inputs, originalTile);
  target.get("btnUndoOpen").click();
  assert.deepEqual(target.doc().inputs, originalTile);
  target.get("tabNormal").click();
  assert.deepEqual(target.doc().inputs, originalNormal);
  assert.equal(target.get("btnUndoOpen").hidden, true);
});

test("不正JSON・別アプリ・未知の形式・欠損・選択できない値は入力を変えず拒否する", (t) => {
  const a = keraba(t), doc = a.doc(), before = a.svg();
  const variants = [
    "{broken", "null", "[]",
    JSON.stringify({ ...doc, format: "bolt" }),
    JSON.stringify({ ...doc, version: 2 }),
    JSON.stringify({ ...doc, roofMode: "unknown" }),
    JSON.stringify({ ...doc, inputs: { ...doc.inputs, extra: 5 } }),
    JSON.stringify({ ...doc, inputs: { ...doc.inputs, pitch: "3" } }),
    JSON.stringify({ ...doc, inputs: { ...doc.inputs, fixHafu: "false" } }),
    JSON.stringify({ ...doc, inputs: { ...doc.inputs, hafu: "unknown" } }),
    JSON.stringify({ ...doc, inputs: { ...doc.inputs, total: 555 } }),
    JSON.stringify({ ...doc, inputs: { ...doc.inputs, name: "a\nb" } }),
    JSON.stringify({ ...doc, inputs: { ...doc.inputs, pitch: 1e100 } }),
    JSON.stringify(doc).replace('"pitch":1', '"pitch":1e400'),
    " ".repeat(1024 * 1024 + 1),
  ];
  const missing = structuredClone(doc);
  delete missing.inputs.pitch;
  variants.push(JSON.stringify(missing));
  const unsafe = JSON.stringify(doc).replace('"inputs":{', '"inputs":{"__proto__":{},');
  variants.push(unsafe);
  for (const text of variants) {
    assert.throws(() => a.w.openProjectText(text, "不正.json"));
    assert.deepEqual(a.doc().inputs, doc.inputs);
    assert.deepEqual(a.svg(), before);
    assert.equal(a.get("btnUndoOpen").hidden, true);
  }
  a.w.openProjectText("\uFEFF" + JSON.stringify(doc), "BOM.json");
  assert.deepEqual(a.doc().inputs, doc.inputs);
});

test("ファイル選択から読み込め、同じファイルの再選択と壊れたJSONのエラー表示も使える", async (t) => {
  const a = keraba(t), doc = a.doc();
  doc.inputs.pitch = 8.5;
  const input = a.get("projectFile"), original = a.w.FileReader.prototype.readAsText;
  const choose = async (text) => {
    let done;
    const loaded = new Promise((resolve) => { done = resolve; });
    a.w.FileReader.prototype.readAsText = function (...args) {
      this.addEventListener("loadend", done);
      return original.apply(this, args);
    };
    Object.defineProperty(input, "files", { configurable: true, value: [new a.w.File([text], "検証用.json")] });
    input.dispatchEvent(new a.w.Event("change", { bubbles: true }));
    await loaded;
  };
  await choose(JSON.stringify(doc));
  assert.equal(a.get("pitch").value, "8.5");
  assert.equal(input.value, "");
  await choose("{broken");
  assert.equal(a.get("pitch").value, "8.5");
  assert.equal(a.get("fileStatus").classList.contains("is-error"), true);
});

test('通常・瓦をクラウドへ保存し、別PCが未接続のまま入力・図・発注書を復元する', async t => {
  const remote = cloud();
  for (const mode of ['normal', 'tile']) {
    const a = keraba(t, { fetcher: remote.fetcher });
    if (mode === 'tile') a.get('tabTile').click();
    a.change('pitch', '4.25');
    a.change('name', '保存検証');
    a.change('notchType', '');
    const doc = a.doc(), svg = a.svg();
    a.get('btnSaveProject').click();
    assert.equal(a.get('projectSaveDialog').open, true);
    a.get('projectSaveName').value = '共有検証_' + mode;
    await submit(a, 'projectSaveForm');
    assert.equal(a.get('projectSaveDialog').open, false);
    assert.match(a.get('fileStatus').textContent, /保存しました/);
    const b = keraba(t, { fetcher: remote.fetcher });
    await openCloud(b, '共有検証_' + mode);
    assert.deepEqual(b.doc().inputs, doc.inputs);
    assert.deepEqual(b.svg(), svg);
    assert.equal(b.get('btnGitHubConnect'), null);
    assert.match(b.get('fileStatus').textContent, /開き/);
    assert.equal(b.w.localStorage.getItem('bolt-proof'), 'keep');
    assert.equal(b.w.localStorage.getItem('kebiki-line.input.v1'), 'keep');
  }
  const writes = remote.calls.filter(call => JSON.parse(call.options.body).action === 'save');
  assert.equal(writes.length, 2);
  for (const call of writes) {
    assert.ok(!call.options.body.includes('test-key'));
    assert.equal(call.options.headers.Authorization, undefined);
  }
});

test('保存名確認・禁止名・キャンセルを維持し、ファイルをダウンロードしない', async t => {
  const remote = cloud(), a = keraba(t, { fetcher: remote.fetcher });
  a.w.URL.createObjectURL = () => { throw new Error('ローカル保存は禁止'); };
  a.change('name', '保存検証');
  const before = a.doc().inputs;
  a.get('btnSaveProject').click();
  assert.equal(a.get('projectSaveName').value, 'ケラバ_保存検証_通常');
  for (const invalid of [' ', 'a/b', 'CON', 'name.']) {
    a.get('projectSaveName').value = invalid;
    await submit(a, 'projectSaveForm');
    assert.equal(remote.calls.length, 0);
  }
  a.get('projectSaveCancel').click();
  assert.deepEqual(a.doc().inputs, before);
  a.get('btnSaveProject').click();
  a.get('projectSaveName').value = '  確認した名前.json  ';
  await submit(a, 'projectSaveForm');
  assert.ok(Boolean(remote.file('確認した名前')));
  assert.deepEqual(a.doc().inputs, before);
  a.get('btnSaveProject').click();
  assert.equal(a.get('projectSaveName').value, '確認した名前');
});

test('接続画面なしで保存でき、開く一覧は自分が保存したデータだけになる', async t => {
  const remote = cloud(), a = keraba(t, { fetcher: remote.fetcher });
  assert.equal(a.get('cloudConnectDialog'), null);
  assert.equal(a.get('cloudToken'), null);
  a.get('btnSaveProject').click();
  assert.equal(a.get('projectSaveDialog').open, true);
  a.get('projectSaveName').value = '本人のデータ';
  await submit(a, 'projectSaveForm');
  const other = keraba(t, { fetcher: remote.fetcher, owner: 'b'.repeat(64) });
  other.get('btnOpenProject').click(); await settled(other);
  assert.equal(other.get('cloudProjectList').children.length, 0);
  a.get('btnOpenProject').click(); await settled(a);
  assert.equal(a.get('cloudProjectList').firstChild.textContent, '本人のデータ');
});

test('同じ名前の未読データは確認なしで置き換えず、確認後も古いSHAで競合を検知する', async t => {
  const remote = cloud(), a = keraba(t, { fetcher: remote.fetcher });
  const doc = a.doc();
  doc.inputs.pitch = 8.5;
  remote.put('既存データ', doc);
  a.get('btnSaveProject').click();
  a.get('projectSaveName').value = '既存データ';
  await submit(a, 'projectSaveForm');
  assert.equal(a.get('projectSaveOverwrite').hidden, false);
  assert.equal(remote.calls.filter(call => JSON.parse(call.options.body).action === 'save').length, 1);
  assert.equal(JSON.parse(remote.file('既存データ').text).inputs.pitch,8.5);
  const newer = { ...doc, inputs: { ...doc.inputs, pitch: 6.5 } };
  remote.put('既存データ', newer);
  a.get('projectSaveOverwriteCheck').checked = true;
  await submit(a, 'projectSaveForm');
  assert.match(a.get('projectSaveError').textContent, /別の画面/);
  assert.equal(JSON.parse(remote.file('既存データ').text).inputs.pitch, 6.5);
  assert.equal(a.get('projectSaveDialog').open, true);
});

test('開いた物件の更新と別PCの競合を区別し、取り込み取消しで元の保存先も戻す', async t => {
  const remote = cloud(), a = keraba(t, { fetcher: remote.fetcher });
  remote.put('元のデータ', a.doc());
  remote.put('別のデータ', a.doc());
  await openCloud(a, '元のデータ');
  a.change('pitch', '3.5');
  a.get('btnSaveProject').click();
  await submit(a, 'projectSaveForm');
  assert.equal(JSON.parse(remote.file('元のデータ').text).inputs.pitch, 3.5);
  await openCloud(a, '別のデータ');
  a.get('btnUndoOpen').click();
  assert.equal(a.get('pitch').value, '3.5');
  a.get('btnSaveProject').click();
  assert.equal(a.get('projectSaveName').value, '元のデータ');
  remote.put('元のデータ', a.doc());
  await submit(a, 'projectSaveForm');
  assert.match(a.get('projectSaveError').textContent, /別の画面/);
});

test('不正なクラウドデータは入力・図・元の保存先を変えず拒否し、保存名はHTMLとして描かない', async t => {
  const remote = cloud(), a = keraba(t, { fetcher: remote.fetcher });
  remote.put('<b>不正データ</b>', { format: 'other' });
  // スラッシュを含まない名前でHTML挿入への耐性を確認する。
  remote.files.set('a'.repeat(64) + ':<img onerror=bad>', { sha: 'bad', text: '{broken' });
  const before = a.doc().inputs, svg = a.svg();
  a.get('btnOpenProject').click(); await settled(a);
  assert.equal(a.get('cloudProjectList').querySelector('img'), null);
  a.get('cloudSearch').value = 'img';
  a.get('cloudSearch').dispatchEvent(new a.w.Event('input'));
  assert.equal(a.get('cloudProjectList').children.length, 1);
  a.get('cloudProjectList').firstChild.click(); await settled(a);
  assert.match(a.get('cloudOpenStatus').textContent, /保存名を入力/);
  assert.deepEqual(a.doc().inputs, before);
  assert.deepEqual(a.svg(), svg);
  remote.files.set('a'.repeat(64) + ':壊れた保存', { sha: '3', text: '{broken' });
  a.get('cloudSearch').value = '';
  a.get('cloudRefresh').click(); await settled(a);
  [...a.get('cloudProjectList').children].find(el => el.textContent === '壊れた保存').click(); await settled(a);
  assert.match(a.get('cloudOpenStatus').textContent, /JSONを読み取れません/);
  assert.deepEqual(a.doc().inputs, before);
});

test('ブラウザに保存先を記憶できない場合は送信せず、入力と保存名を残す',async t=>{
  const remote=cloud(),a=keraba(t,{fetcher:remote.fetcher,blocked:true});
  a.change('pitch','5.5');a.get('btnSaveProject').click();a.get('projectSaveName').value='保存検証';
  await submit(a,'projectSaveForm');
  assert.equal(remote.calls.length,0);assert.equal(a.get('pitch').value,'5.5');
  assert.equal(a.get('projectSaveName').value,'保存検証');assert.match(a.get('projectSaveError').textContent,/保存先を記憶できません/);
});

test('起動と通常の入力では外部送信せず、保存操作のときだけ通信する', t => {
  const remote = cloud(), a = keraba(t, { fetcher: remote.fetcher });
  a.change('pitch', '3.5');
  a.get('tabTile').click();
  a.change('pitch', '7.5');
  assert.equal(remote.calls.length, 0);
});

test('取得待ちの入力変更を読み出しで上書きせず、再選択で読み込める', async t => {
  const remote = cloud();
  let release, pause = true;
  const a = keraba(t, { fetcher: async (url, options) => {
    if (JSON.parse(options.body).action === 'load' && pause) await new Promise(resolve => { release = resolve; });
    return remote.fetcher(url, options);
  } });
  const doc = a.doc(); doc.inputs.pitch = 7.5;
  remote.put('待機中の検証', doc);
  a.get('btnOpenProject').click(); await settled(a);
  a.get('cloudProjectList').firstChild.click();
  a.change('pitch', '3.5');
  release(); await settled(a);
  assert.equal(a.get('pitch').value, '3.5');
  assert.match(a.get('cloudOpenStatus').textContent, /入力が変わりました/);
  pause = false;
  a.get('cloudProjectList').firstChild.click(); await settled(a);
  assert.equal(a.get('pitch').value, '7.5');
});

test('同名への明示的な上書き確認で更新し、保存通信中の追加入力は保存済みと扱わない', async t => {
  const remote = cloud();
  let release;
  const a = keraba(t, { fetcher: async (url, options) => {
    if (JSON.parse(options.body).action === 'save' && JSON.parse(options.body).revision!==null) await new Promise(resolve => { release = resolve; });
    return remote.fetcher(url, options);
  } });
  remote.put('上書き検証', a.doc());
  a.change('pitch', '4.25');
  a.get('btnSaveProject').click(); a.get('projectSaveName').value = '上書き検証';
  await submit(a, 'projectSaveForm');
  a.get('projectSaveOverwriteCheck').checked = true;
  a.get('projectSaveForm').dispatchEvent(new a.w.Event('submit', { bubbles: true, cancelable: true }));
  a.change('pitch', '5.5');
  release(); await settled(a);
  assert.equal(JSON.parse(remote.file('上書き検証').text).inputs.pitch, 4.25);
  assert.equal(a.get('pitch').value, '5.5');
  assert.match(a.get('fileStatus').textContent, /もう一度保存/);
});

test('保存・開く・リセットを並べ、未保存のリセットは確認し、キャンセルで入力と図を維持する', t => {
  const a=keraba(t);
  assert.deepEqual([...a.w.document.querySelectorAll('.file-buttons button')].map(el=>el.textContent),['保存','開く','リセット']);
  assert.equal(a.w.document.querySelectorAll('#btnReset').length,1);
  a.change('pitch','5.5'); const before=a.doc().inputs, svg=a.svg();
  a.get('btnReset').click(); assert.equal(a.get('projectResetDialog').open,true);
  a.get('projectResetCancel').click();
  assert.deepEqual(a.doc().inputs,before);assert.deepEqual(a.svg(),svg);
  a.get('btnReset').click();a.get('projectResetConfirm').click();
  assert.equal(a.get('pitch').value,''); assert.match(a.get('fileStatus').textContent,/保存済みデータは残って/);
  a.get('btnReset').click();assert.equal(a.get('projectResetDialog').open,false);
});

test('保存済みのリセットは再確認せず、通常・瓦とクラウドの保存内容を削除しない',async t=>{
  const remote=cloud(),a=keraba(t,{fetcher:remote.fetcher});
  a.change('pitch','3.5');a.get('btnSaveProject').click();a.get('projectSaveName').value='リセット検証';
  await submit(a,'projectSaveForm');const cloudText=remote.file('リセット検証').text;
  const writes=remote.calls.length;
  a.get('btnReset').click();assert.equal(a.get('projectResetDialog').open,false);assert.equal(a.get('pitch').value,'');
  assert.equal(remote.file('リセット検証').text,cloudText);assert.equal(remote.calls.length,writes);
  a.get('tabTile').click();a.change('pitch','7.5');a.get('btnReset').click();
  assert.equal(a.get('projectResetDialog').open,true);assert.equal(a.get('pitch').value,'7.5');a.get('projectResetCancel').click();
  a.get('tabNormal').click();assert.equal(a.get('pitch').value,'');
});

test('再起動後も未保存変更を判別し、読み込み取消しでは元の確認状態へ戻す',async t=>{
  const remote=cloud(),a=keraba(t,{fetcher:remote.fetcher});
  a.change('pitch','3.5');a.get('btnSaveProject').click();a.get('projectSaveName').value='保存済み';await submit(a,'projectSaveForm');
  a.change('pitch','4.5');
  const b=keraba(t,{fetcher:remote.fetcher});
  for(const key of Object.keys(a.w.localStorage))b.w.localStorage.setItem(key,a.w.localStorage.getItem(key));
  b.w.eval(fs.readFileSync(path.join(__dirname,'../apps/keraba/cloud-ui.js'),'utf8'));
  b.change('pitch','4.5');b.get('btnReset').click();assert.equal(b.get('projectResetDialog').open,true);b.get('projectResetCancel').click();
  remote.put('読み込むデータ',a.doc());await openCloud(b,'読み込むデータ');b.get('btnUndoOpen').click();b.get('btnReset').click();assert.equal(b.get('projectResetDialog').open,true);
});

test('通常・瓦のリセットで寸法・物件情報・条件を空欄にし、図を計算済みとして表示しない',t=>{
  for(const mode of ['normal','tile']){
    const a=keraba(t);
    if(mode==='tile')a.get('tabTile').click();
    a.change('name','入力確認');a.get('btnReset').click();a.get('projectResetConfirm').click();
    for(const el of a.get('form').querySelectorAll('input[type="number"],input[type="text"],select')) assert.equal(el.value,'',el.id);
    for(const key of ['fixHafu','fixHanaShimo','fixHanaKami'])assert.equal(a.get(key).checked,false);
    assert.equal(a.get('total').value,'500');assert.equal(a.get('dHana').checked,true);
    assert.match(a.get('sheet').textContent,/必要な寸法を入力/);assert.match(a.get('sheetOrd').textContent,/必要な寸法を入力/);
    assert.equal(a.get('btnPrintDwg').disabled,true);assert.equal(a.get('btnPrintOrd').disabled,true);
    assert.ok(!a.svg().join('').match(/NaN|Infinity/));
    a.change('pitch','4.25');assert.equal(a.get('moyaSize').value,'');assert.equal(a.get('normalHafuHeight').value,'');
    assert.match(a.get('sheet').textContent,/必要な寸法を入力/);
  }
});

test('空欄のまま再起動・クラウド保存・読み出しができ、以前の初期値を補完しない',async t=>{
  const remote=cloud(),a=keraba(t,{fetcher:remote.fetcher});
  a.get('btnReset').click();a.get('projectResetConfirm').click();
  const empty=a.doc().inputs;
  const restarted=keraba(t,{saved:{normal:empty}});
  assert.deepEqual(restarted.doc().inputs,empty);assert.match(restarted.get('sheet').textContent,/必要な寸法を入力/);
  a.get('btnSaveProject').click();a.get('projectSaveName').value='未入力の保存';await submit(a,'projectSaveForm');
  const b=keraba(t,{fetcher:remote.fetcher});await openCloud(b,'未入力の保存');
  assert.deepEqual(b.doc().inputs,empty);assert.match(b.get('sheet').textContent,/必要な寸法を入力/);
});

test('空欄から必要な寸法を入力すると図を再開し、入力値を既定寸法で置き換えない',t=>{
  const a=keraba(t);a.get('btnReset').click();a.get('projectResetConfirm').click();
  const values={pitch:'3.5',tNoji:'12',hTaruki:'75',moyaSize:'120',notchType:'standard',ovShimo:'80',ovKami:'60',
    normalHafuWidth:'35',normalHafuHeight:'180',clearance:'0',hafu:'on',hanaShimo:'none',hanaKami:'none'};
  for(const [key,value]of Object.entries(values))a.change(key,value);
  assert.ok(!a.get('sheet').textContent.includes('必要な寸法を入力'));
  assert.equal(a.get('moyaSize').value,'120');assert.equal(a.get('normalHafuHeight').value,'180');
  assert.equal(a.get('btnPrintDwg').disabled,false);
});

test('リセット後は作図に足りない必須欄だけを示し、0の入力でも条件がそろえば色と案内を消す',t=>{
  for(const mode of ['normal','tile']){
    const a=keraba(t), missing=id=>a.get(id).classList.contains('required-missing');
    if(mode==='tile')a.get('tabTile').click();
    a.get('btnReset').click();a.get('projectResetConfirm').click();
    for(const id of ['pitch','tNoji','hTaruki','moyaSize','notchType','ovShimo','ovKami','hafu','hanaShimo','hanaKami'])assert.equal(missing(id),true,id);
    assert.equal(missing('notchRef'),false);
    for(const id of ['name','material','client','total','zoom'])assert.equal(missing(id),false,id);
    assert.equal(a.get('drawingRequiredHint').hidden,false);
    assert.match(a.get('drawingRequiredHint').textContent,/どれか1つ/);
    for(const id of ['hafu','hanaShimo','hanaKami'])a.change(id,'none');
    for(const id of ['clearance','normalHafuWidth','normalHafuHeight','tileHanaSOffset','tileHanaKOffset','tileHafuOffset'])assert.equal(missing(id),false,id);
    for(const [id,value]of Object.entries({pitch:'1.33',tNoji:'12',hTaruki:'60',moyaSize:'105',notchType:'centerNotch',ovShimo:'0',ovKami:'0'}))a.change(id,value);
    assert.equal(a.get('form').querySelectorAll('.required-missing,.required-reference').length,0);
    assert.equal(a.get('drawingRequiredHint').hidden,true);
    assert.ok(!a.get('sheet').textContent.includes('必要な寸法を入力'));
  }
});

test('不足する共通板厚と固定成は見える入力欄を色付けし、使わない部材は対象から外す',t=>{
  const a=keraba(t), missing=id=>a.get(id).classList.contains('required-missing');
  a.change('hafu','none');a.change('hanaShimo','none');a.change('hanaKami','cutBottom');
  a.change('normalHanaKamiWidth','');
  assert.equal(missing('normalHanaKamiWidth'),true);
  assert.equal(missing('normalHanaShimoWidth'),false);
  assert.equal(missing('tileHanaKamiWidth'),false);
  assert.equal(missing('tHana'),false);
  assert.equal(a.get('normalHanaKamiWidth').getAttribute('aria-describedby'),'drawingRequiredHint');
  a.change('normalHanaKamiWidth','30');a.change('normalHanaKamiHeight','175');
  assert.equal(a.get('drawingRequiredHint').hidden,true);
  assert.ok(!a.get('sheet').textContent.includes('必要な寸法を入力'));
  a.change('normalHanaKamiHeight','');
  assert.equal(missing('normalHanaKamiHeight'),true);
  assert.match(a.get('sheet').textContent,/必要な寸法を入力/);
  a.change('normalHanaKamiHeight','175');assert.equal(missing('normalHanaKamiHeight'),false);
});

test('成の基準が未固定なら固定チェックを案内し、1つ固定すると候補の色をすべて消す',t=>{
  const a=keraba(t);
  const fixed=a.get('form').querySelector('[data-fixed-for="fixHafu"]');
  fixed.checked=false;fixed.dispatchEvent(new a.w.Event('input',{bubbles:true}));
  assert.equal(fixed.closest('.fixcheck').classList.contains('required-reference'),true);
  assert.equal(a.get('normalHafuHeight').classList.contains('required-missing'),false);
  assert.match(a.get('drawingRequiredHint').textContent,/固定/);
  assert.match(a.get('sheet').textContent,/必要な寸法を入力/);
  fixed.checked=true;fixed.dispatchEvent(new a.w.Event('input',{bubbles:true}));
  assert.equal(a.get('form').querySelectorAll('.required-missing,.required-reference').length,0);
  assert.equal(a.get('drawingRequiredHint').hidden,true);
  assert.equal(a.get('btnPrintDwg').disabled,false);
});

test('瓦の不足する基準・オフセットを案内し、通常への切替と保存復元でも色付けを更新する',t=>{
  const a=keraba(t);a.get('tabTile').click();
  a.change('tileHanaSOffset','');
  assert.equal(a.get('tileHanaSOffset').classList.contains('required-missing'),true);
  const saved=a.doc();
  const restored=keraba(t);restored.open(saved);
  assert.equal(restored.get('tileHanaSOffset').classList.contains('required-missing'),true);
  restored.change('tileHanaSOffset','0');assert.equal(restored.get('drawingRequiredHint').hidden,true);
  a.change('tileHanaKRef','');assert.equal(a.get('tileHanaKRef').classList.contains('required-missing'),true);
  a.change('hanaKami','none');assert.equal(a.get('tileHanaKRef').classList.contains('required-missing'),false);
  a.get('tabNormal').click();assert.equal(a.get('form').querySelectorAll('.required-missing').length,0);
  a.get('tabTile').click();assert.equal(a.get('tileHanaSOffset').classList.contains('required-missing'),true);
  a.change('tileHanaSOffset','0');assert.equal(a.get('drawingRequiredHint').hidden,true);
});

test('新しい名前への保存は事前読込をせず1回の通信で完了し、同名の確認も追加読込をしない',async t=>{
  const remote=cloud(),a=keraba(t,{fetcher:remote.fetcher});
  a.get('btnSaveProject').click();a.get('projectSaveName').value='通信回数確認';await submit(a,'projectSaveForm');
  assert.deepEqual(remote.calls.map(call=>JSON.parse(call.options.body).action),['save']);
  const b=keraba(t,{fetcher:remote.fetcher});b.get('btnSaveProject').click();b.get('projectSaveName').value='通信回数確認';
  await submit(b,'projectSaveForm');assert.equal(b.get('projectSaveOverwrite').hidden,false);
  assert.deepEqual(remote.calls.map(call=>JSON.parse(call.options.body).action),['save','save']);
  b.get('projectSaveOverwriteCheck').checked=true;await submit(b,'projectSaveForm');
  assert.deepEqual(remote.calls.map(call=>JSON.parse(call.options.body).action),['save','save','save']);
  assert.equal(b.get('projectSaveDialog').open,false);
});
