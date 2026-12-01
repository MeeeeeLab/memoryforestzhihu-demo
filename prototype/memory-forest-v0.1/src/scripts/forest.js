import { bindImagePicker, closeImageViewer, showMemoryImages } from "./memory-image.js";
import { createResonanceAnalysis, resonanceEnabled } from "./memory-resonance.js";
import { deleteTree, getPersonalForest, getPersonalStory, getPresetForest, storageErrorMessage, updateStory } from "./tree-store.js";

(function(){
  "use strict";
  var root=document.getElementById("mf-public-forest");
  if(!root) return;
  var phone=document.getElementById("mfpPhone");
  var scene=document.getElementById("mfpScene");
  var hits=document.getElementById("mfpHits");
  if(!phone||!scene||!hits) return;

  var SVGNS="http://www.w3.org/2000/svg";
  function rng(seed){var s=seed>>>0||1;return function(){s^=s<<13;s^=s>>>17;s^=s<<5;s>>>=0;return s/4294967296;};}
  function f(n){return Math.round(n*100)/100;}

  /* ---------- tree geometry ----------
     Crowns are closed organic outlines (a wobbled radial boundary smoothed with
     Catmull-Rom), not stacks of circles. Each template supplies its own lobe
     arrangement, so silhouettes differ per species rather than per random seed. */

  /* smooth closed path through points */
  function closedPath(pts){
    var n=pts.length, d="M"+f(pts[0][0])+" "+f(pts[0][1]);
    for(var i=0;i<n;i++){
      var p0=pts[(i-1+n)%n], p1=pts[i], p2=pts[(i+1)%n], p3=pts[(i+2)%n];
      d+="C"+f(p1[0]+(p2[0]-p0[0])/6)+" "+f(p1[1]+(p2[1]-p0[1])/6)
        +","+f(p2[0]-(p3[0]-p1[0])/6)+" "+f(p2[1]-(p3[1]-p1[1])/6)
        +","+f(p2[0])+" "+f(p2[1]);
    }
    return d+"Z";
  }

  /* one organic foliage mass: three harmonics at falling amplitude give a
     continuous, non-repeating edge; fewer straight chords than before because
     the point count now scales with radius and never drops below 22 */
  function lobe(cx,cy,r,squash,rand,bumps,rough){
    var steps=Math.max(22,Math.round(r*1.5));
    if(steps>44) steps=44;
    var p1=rand()*6.283, p2=rand()*6.283, p3=rand()*6.283;
    var pts=[];
    for(var i=0;i<steps;i++){
      var a=i/steps*6.283;
      var k=1+bumps*0.26*Math.sin(3*a+p1)
             +bumps*0.14*Math.sin(5*a+p2)
             +bumps*0.07*Math.sin(8*a+p3)
             +(rand()*2-1)*rough;
      pts.push([cx+Math.cos(a)*r*k, cy+Math.sin(a)*r*k*squash]);
    }
    return closedPath(pts);
  }

  var mfpUid=0;
  function buildTree(cfg){
    var rand=rng(cfg.seed);
    var uid=++mfpUid;
    var jit=function(a){return (rand()*2-1)*a;};
    var detail=cfg.detail||"near";
    var parts=[],leaves=[];
    var h=cfg.trunk, lean=cfg.lean;
    var topX=Math.sin(lean)*h, topY=-h;

    /* ---- trunk: filled tapered shape with a root flare, so the crown sits on
       real structure instead of floating above a hairline ---- */
    function trunk(bx,hh,w,ln,flare){
      var tx=bx+Math.sin(ln)*hh, ty=-hh, tw=w*0.26;
      var bend=w*0.5;
      var s='<path class="mfp-trunk" d="M'+f(bx-w*flare)+' 0'
        +'C'+f(bx-w*0.5)+' '+f(-hh*0.18)+','+f(bx-w*0.42-bend*0.2)+' '+f(-hh*0.55)+','+f(tx-tw)+' '+f(ty)
        +'L'+f(tx+tw)+' '+f(ty)
        +'C'+f(bx+w*0.42+bend*0.2)+' '+f(-hh*0.55)+','+f(bx+w*0.5)+' '+f(-hh*0.18)+','+f(bx+w*flare)+' 0'
        +'Q'+f(bx)+' '+f(w*0.3)+' '+f(bx-w*flare)+' 0Z"/>';
      /* structure between trunk and crown: a moonlit bark seam down one side,
         so the two forms read as joined rather than stacked */
      if(detail==="near"){
        s+='<path class="mfp-bark" d="M'+f(bx+w*0.26)+' '+f(-w*0.2)
          +'C'+f(bx+w*0.3)+' '+f(-hh*0.34)+','+f(tx+tw*0.5)+' '+f(-hh*0.62)+','+f(tx+tw*0.2)+' '+f(ty+w*0.3)
          +'" stroke-width="'+f(w*0.2)+'"/>';
      }
      return s;
    }

    /* ---- limbs: a few deliberate boughs that reach into the crown ---- */
    var limbs=[];
    function limb(x,y,ang,len,w,depth){
      var ex=x+Math.sin(ang)*len, ey=y-Math.cos(ang)*len;
      var cx=x+Math.sin(ang-0.18)*len*0.52, cy=y-Math.cos(ang)*len*0.56;
      limbs.push('<path class="mfp-branch" d="M'+f(x)+' '+f(y)+'Q'+f(cx)+' '+f(cy)+' '+f(ex)+' '+f(ey)
        +'" stroke-width="'+f(w)+'"/>');
      if(depth>=cfg.depth) return;
      var n=rand()<0.4?3:2;
      for(var i=0;i<n;i++){
        var t=n===1?0:(i/(n-1))*2-1;
        limb(ex,ey,ang+t*cfg.spread+jit(0.12),len*(0.66+jit(0.06)),
             Math.max(w*0.6,0.9),depth+1);
      }
    }

    var trunks=cfg.trunks||[[0,h,cfg.width,lean]];
    trunks.forEach(function(tk){
      /* far trees keep a slimmer but still visible trunk so crowns never float */
      parts.push(trunk(tk[0],tk[1],tk[2],tk[3],detail==="far"?1.25:1.45));
      if(detail!=="far"){
        var tx=tk[0]+Math.sin(tk[3])*tk[1];
        /* boughs are short and reach up INTO the crown, never past its edge */
        limb(tx,-tk[1],tk[3]-cfg.spread*0.7,cfg.crown*0.5,tk[2]*0.5,1);
        limb(tx,-tk[1],tk[3]+cfg.spread*0.8,cfg.crown*0.45,tk[2]*0.46,1);
        if(detail==="near") limb(tx,-tk[1]*0.8,tk[3]+cfg.spread*1.1,cfg.crown*0.34,tk[2]*0.4,2);
      }
    });

    /* ---- crown: one unifying mass first, so lobes read as a single canopy
       instead of separate puffs; then the template's lobes carve the profile ---- */
    var R=cfg.crown, bumps=detail==="far"?0.42:0.8, rough=detail==="far"?0.02:0.045;
    var hx=0,hy=0,hr=0;
    cfg.lobes.forEach(function(L){hx+=L[0];hy+=L[1];});
    hx=hx/cfg.lobes.length; hy=hy/cfg.lobes.length;
    cfg.lobes.forEach(function(L){
      var d=Math.sqrt((L[0]-hx)*(L[0]-hx)+(L[1]-hy)*(L[1]-hy))+L[2];
      if(d>hr) hr=d;
    });
    var hullPath=lobe(topX+hx*R, topY+hy*R, hr*R*0.9, cfg.hull||0.86, rand, bumps, rough);
    var clipId="mfpCrown"+uid;
    parts.push('<clipPath id="'+clipId+'"><path d="'+hullPath+'"/></clipPath>');
    /* boughs are clipped to the crown: no stroke can escape past the canopy edge */
    if(limbs.length) parts.push('<g clip-path="url(#'+clipId+')">'+limbs.join("")+'</g>');
    leaves.push('<path class="mfp-leaf--dark" d="'+hullPath+'"/>');

    cfg.lobes.forEach(function(L){
      var cx=topX+L[0]*R, cy=topY+L[1]*R, r=L[2]*R;
      if(detail==="far"&&L[3]!=="dark") return;
      leaves.push('<path class="mfp-leaf--'+L[3]+'" d="'
        +lobe(cx,cy,r,L[4]||0.84,rand,bumps,rough)+'"/>');
    });

    /* skirt: small masses hanging below the hull's lower edge so the canopy
       underside is scalloped instead of cut off by a straight chord */
    if(detail!=="far"){
      var sn=detail==="near"?4:3;
      for(var si=0;si<sn;si++){
        var sa=(si+0.5)/sn*Math.PI;           /* spread across the lower arc */
        var sr2=hr*R*0.88;
        var sxp=topX+hx*R-Math.cos(sa)*sr2;
        var syp=topY+hy*R+Math.sin(sa)*sr2*(cfg.hull||0.86)*0.82;
        leaves.push('<path class="mfp-leaf--dark" d="'
          +lobe(sxp,syp,R*(0.2+rand()*0.12),0.86,rand,bumps*1.2,rough*1.3)+'"/>');
      }
    }

    /* ---- near trees: rim light from the moon. Clipped to the crown hull so it
       reads as light falling on the canopy, not as separate pale discs ---- */
    if(detail!=="far"){
      var rim='';
      cfg.lobes.forEach(function(L){
        if(L[3]!=="dark") return;
        /* light comes from the moon at upper RIGHT: offset highlights +x, -y.
           two tonal steps so the lit side falls off instead of reading flat */
        var cx=topX+L[0]*R+L[2]*R*0.42, cy=topY+L[1]*R-L[2]*R*0.36;
        rim+='<path class="mfp-leaf--mid" d="'+lobe(cx,cy,L[2]*R*0.56,0.82,rand,bumps*1.1,rough*1.3)+'"/>';
        rim+='<path class="mfp-leaf--lit" d="'
          +lobe(cx+L[2]*R*0.1,cy-L[2]*R*0.08,L[2]*R*0.34,0.8,rand,bumps*1.2,rough*1.4)+'"/>';
      });
      /* interior texture tufts, kept INSIDE the hull so nothing floats */
      if(detail==="near"){
        for(var i=0;i<6;i++){
          var a=rand()*6.283, rr=hr*R*0.62*Math.sqrt(rand());
          rim+='<path class="mfp-leaf--mid" d="'
            +lobe(topX+hx*R+Math.cos(a)*rr, topY+hy*R+Math.sin(a)*rr*0.8,
                  R*(0.13+rand()*0.08),0.84,rand,1.1,0.08)+'"/>';
        }
      }
      leaves.push('<g clip-path="url(#'+clipId+')" filter="url(#mfpSoft)">'+rim+'</g>');
    }
    if(detail==="near"){
      /* ground contact: a wider root flare that terminates the trunk on the
         ground plane instead of letting it fade into the shadow */
      var fw=cfg.width*2.1;
      parts.push('<path class="mfp-root" d="M'+f(-fw)+' 1Q'+f(-cfg.width*0.7)+' '
        +f(-cfg.width*1.05)+' 0 0Q'+f(cfg.width*0.7)+' '+f(-cfg.width*1.05)+' '+f(fw)+' 1Z"/>');
    }

    return '<g class="mfp-crown">'+parts.join("")+'</g><g class="mfp-foliage">'+leaves.join("")+'</g>';
  }

  /* 5 reusable templates. lobes = [dx, dy, r, tone, squash] in crown-radius units.
     Each template is a different silhouette FAMILY (spreading / leaning /
     columnar / twin / simple cone), not one shape at different scales. */
  var SHAPES={
    /* 阔叶大树：宽展、冠幅横向、分层最多（近景主树） */
    broad:{seed:1771,trunk:46,width:7.4,lean:-0.04,crown:31,depth:3,spread:0.52,
      detail:"near",hull:0.74,
      lobes:[[-0.66,-0.12,0.56,"dark",0.9],[0.62,-0.22,0.52,"dark",0.88],
             [-0.04,-0.66,0.56,"dark",0.84],[-0.16,0.16,0.62,"dark",0.74],
             [0.3,-0.86,0.34,"mid",0.9],[-0.72,-0.56,0.32,"mid",0.9]]},
    /* 斜生树：整冠偏向一侧，干明显倾斜，轮廓不对称 */
    lean:{seed:9041,trunk:42,width:7,lean:0.2,crown:25,depth:3,spread:0.6,
      detail:"near",hull:0.9,
      lobes:[[0.42,-0.2,0.6,"dark",0.86],[-0.26,0.1,0.44,"dark",0.8],
             [0.76,-0.62,0.4,"dark",0.84],[0.2,-0.76,0.38,"mid",0.88]]},
    /* 细直小树：窄而高，纵向堆叠（回应树，年轻） */
    column:{seed:4523,trunk:34,width:6.4,lean:-0.08,crown:19,depth:2,spread:0.4,
      detail:"near",hull:1.4,
      lobes:[[0,-0.2,0.58,"dark",1.25],[-0.1,-1.0,0.48,"dark",1.15],
             [0.12,-1.68,0.32,"dark",1.0],[0.06,-1.2,0.22,"mid",1.0]]},
    /* 双干树：两个冠体并生，轮廓有明显凹口 */
    twin:{seed:6210,trunk:30,width:5,lean:0.05,crown:21,depth:2,spread:0.54,
      detail:"mid",hull:0.8,
      trunks:[[-5,31,4.8,-0.2],[5,24,4,0.24]],
      lobes:[[-0.6,-0.24,0.54,"dark",0.84],[0.66,0,0.46,"dark",0.82],
             [0,-0.58,0.4,"dark",0.86]]},
    /* 远景剪影：单一锥形轮廓、无内部细节 */
    far:{seed:3307,trunk:28,width:3.2,lean:0.03,crown:15,depth:1,spread:0.5,
      detail:"far",hull:0.96,
      lobes:[[0,-0.3,0.72,"dark",0.92],[-0.4,0.16,0.4,"dark",0.8],
             [0.42,0.1,0.38,"dark",0.8]]}
  };

  var publicForest=getPresetForest();
  var forest=publicForest;

  /* ---- scene build ---- */
  var tagEl=document.getElementById("mfpTag");
  var tagTitle=document.getElementById("mfpTagTitle");
  var tagMeta=document.getElementById("mfpTagMeta");
  var sheet=document.getElementById("mfpSheet");
  var sheetBody=document.getElementById("mfpSheetBody");
  var sheetKicker=document.getElementById("mfpSheetKicker");
  var sheetTitle=document.getElementById("mfpSheetTitle");
  var sheetText=document.getElementById("mfpSheetText");
  var storyDates=document.getElementById("mfpMemoryDates");
  var storyImages=document.getElementById("mfpStoryImages");
  var plantedTimeFormat=new Intl.DateTimeFormat("zh-CN",{dateStyle:"medium",timeStyle:"short"});
  var sheetRel=document.getElementById("mfpSheetRel");
  var cta=document.getElementById("mfpCta");
  var intro=document.getElementById("mfpIntro");
  var introTitle=intro.firstChild;
  var introHint=intro.querySelector("span");
  var publicButton=document.getElementById("mfpSpacePublic");
  var mineButton=document.getElementById("mfpSpaceMine");
  var forestControls=[hits,document.getElementById("mfpDock"),root.querySelector(".mfp-chrome-top")];
  var spaceLabel=root.querySelector(".mfp-seal");
  var leaderPath=document.getElementById("mfpLeaderPath");
  var leaderDot=document.getElementById("mfpLeaderDot");

  /* two depth rows: the deepest row is smaller, paler and more fogged than the
     second. [x, y, scale, seed, template] */
  var FAR_DEEP=[[22,392,.3,311,"far"],[70,386,.26,722,"far"],[120,390,.29,180,"twin"],
                [168,384,.25,955,"far"],[214,389,.28,406,"far"],[262,383,.24,618,"twin"],
                [308,388,.27,830,"far"],[352,385,.3,245,"far"]];
  var FAR_NEAR=[[12,420,.46,1301,"far"],[58,410,.4,1722,"twin"],[104,424,.44,1180,"far"],
                [152,406,.37,1955,"far"],[200,418,.42,1406,"twin"],[248,404,.36,1618,"far"],
                [296,421,.41,1830,"far"],[340,408,.46,1245,"far"],[378,424,.42,1540,"far"]];
  /* mid band: silhouettes with a little more structure, between fog and focus */
  var MID_ROW=[[36,486,.72,2311,"twin"],[142,458,.4,2722,"far"],[262,476,.62,2180,"twin"],
               [352,462,.44,2955,"far"],[196,496,.78,2404,"far"],[92,464,.36,2611,"far"],
               [312,500,.68,2808,"far"]];

  function defs(){
    return '<defs>'
      +'<linearGradient id="mfpSky" x1="0" y1="0" x2="0" y2="1">'
      +'<stop offset="0" stop-color="var(--mf-sky-top)"/><stop offset="1" stop-color="var(--mf-sky-bot)"/></linearGradient>'
      +'<linearGradient id="mfpGrd" x1="0" y1="0" x2="0" y2="1">'
      +'<stop offset="0" stop-color="var(--mf-ground2)"/><stop offset="1" stop-color="var(--mf-ground)"/></linearGradient>'
      +'<linearGradient id="mfpMist" x1="0" y1="0" x2="0" y2="1">'
      +'<stop offset="0" stop-color="var(--mf-mist)" stop-opacity="0"/>'
      +'<stop offset=".5" stop-color="var(--mf-mist)" stop-opacity=".8"/>'
      +'<stop offset="1" stop-color="var(--mf-mist)" stop-opacity="0"/></linearGradient>'
      +'<linearGradient id="mfpMist2" x1="0" y1="0" x2="0" y2="1">'
      +'<stop offset="0" stop-color="var(--mf-mist)" stop-opacity="0"/>'
      +'<stop offset=".5" stop-color="var(--mf-mist)" stop-opacity=".42"/>'
      +'<stop offset="1" stop-color="var(--mf-mist)" stop-opacity="0"/></linearGradient>'
      +'<radialGradient id="mfpShadow"><stop offset="0" stop-color="var(--mf-shadow)" stop-opacity=".85"/>'
      +'<stop offset=".5" stop-color="var(--mf-shadow)" stop-opacity=".42"/>'
      +'<stop offset="1" stop-color="var(--mf-shadow)" stop-opacity="0"/></radialGradient>'
      +'<radialGradient id="mfpWarm"><stop offset="0" stop-color="var(--mf-glow)" stop-opacity=".075"/>'
      +'<stop offset=".55" stop-color="var(--mf-glow)" stop-opacity=".03"/>'
      +'<stop offset="1" stop-color="var(--mf-glow)" stop-opacity="0"/></radialGradient>'
      +'<radialGradient id="mfpHalo"><stop offset="0" stop-color="var(--mf-glow)" stop-opacity=".5"/>'
      +'<stop offset=".55" stop-color="var(--mf-glow)" stop-opacity=".12"/>'
      +'<stop offset="1" stop-color="var(--mf-glow)" stop-opacity="0"/></radialGradient>'
      +'<linearGradient id="mfpHz" x1="0" y1="0" x2="1" y2="0">'
      +'<stop offset="0" stop-color="var(--mf-horizon)" stop-opacity="0"/>'
      +'<stop offset=".42" stop-color="var(--mf-horizon)" stop-opacity=".4"/>'
      +'<stop offset=".6" stop-color="var(--mf-horizon)" stop-opacity=".4"/>'
      +'<stop offset="1" stop-color="var(--mf-horizon)" stop-opacity="0"/></linearGradient>'
      +'<radialGradient id="mfpMoon"><stop offset="0" stop-color="var(--mf-glow)" stop-opacity=".22"/>'
      +'<stop offset="1" stop-color="var(--mf-glow)" stop-opacity="0"/></radialGradient>'
      +'<radialGradient id="mfpDisc"><stop offset="0" stop-color="var(--mf-glow)" stop-opacity=".2"/>'
      +'<stop offset=".62" stop-color="var(--mf-glow)" stop-opacity=".13"/>'
      +'<stop offset="1" stop-color="var(--mf-glow)" stop-opacity="0"/></radialGradient>'
      +'<filter id="mfpSoft" x="-25%" y="-25%" width="150%" height="150%">'
      +'<feGaussianBlur stdDeviation="1.6"/></filter>'
      +'</defs>';
  }

  function ground(){
    return '<rect x="0" y="0" width="390" height="844" fill="url(#mfpSky)"/>'
      +'<circle class="mfp-moon" cx="300" cy="206" r="140" fill="url(#mfpMoon)"/>'
      +'<circle class="mfp-moon" cx="300" cy="206" r="26" fill="url(#mfpDisc)"/>'
      +'<path d="M0 392C70 374 128 398 196 388S318 368 390 386V432H0Z" fill="var(--mf-hill)" opacity=".9"/>'
      +'<path d="M0 436C84 424 150 442 242 434S330 424 390 432V844H0Z" fill="url(#mfpGrd)"/>'
      /* horizon fades out toward both edges so it never reads as a full-width rule */
      +'<path d="M0 436C84 424 150 442 242 434S330 424 390 432" fill="none" stroke="url(#mfpHz)" stroke-width="1.4"/>'
      +'';
  }

  function shadow(t){
    var cfg=SHAPES[t.shape];
    /* shadow stretches left, away from the moon at upper right, and its width
       follows the template's crown spread rather than one reused ellipse */
    var w=(cfg.crown*1.25+cfg.width*1.6)*t.s, h=(cfg.crown*0.2+2)*t.s;
    return '<ellipse class="mfp-shadow" cx="'+f(-w*0.16)+'" cy="2" rx="'+f(w)+'" ry="'+f(h)+'" fill="url(#mfpShadow)"/>';
  }

  function row(list,cls,op){
    var g='<g class="'+cls+'">';
    list.forEach(function(p,i){
      /* vary crown proportion and mirror alternates so a repeated template does
         not read as the same stamp across the row */
      var r=rng(p[3]), base=SHAPES[p[4]||"far"];
      var cfg=Object.assign({},base,{seed:p[3],detail:"far",
        crown:base.crown*(0.84+r()*0.34),
        hull:(base.hull||0.9)*(0.9+r()*0.26),
        trunk:base.trunk*(0.9+r()*0.26)});
      var flip=(i%2)?' scale(-1,1)':'';
      g+='<g class="mfp-silhouette" transform="translate('+p[0]+' '+p[1]+') scale('+p[2]+')'+flip+'"'
        +' opacity="'+op+'">'+buildTree(cfg)+'</g>';
    });
    return g+'</g>';
  }

  function resonanceCurve(a,b){
    var x=(a.x+b.x)/2, y=Math.min(788,Math.max(a.y,b.y)+65);
    return {d:"M"+a.x+" "+a.y+"Q"+x+" "+y+" "+b.x+" "+b.y,
      x:x,y:(a.y+b.y)/4+y/2};
  }

  function sceneHTML(){
    var html=defs()+ground();

    /* depth band 1: deepest row, then fog drawn OVER it */
    html+=row(FAR_DEEP,"mfp-deep",".62");
    html+='<rect x="0" y="344" width="390" height="120" fill="url(#mfpMist)"/>';
    /* depth band 2: nearer far-row, lighter fog over it */
    html+=row(FAR_NEAR,"mfp-far",".85");
    html+='<rect x="0" y="378" width="390" height="104" fill="url(#mfpMist2)"/>';
    /* depth band 3: mid silhouettes standing on the ground plane */
    html+=row(MID_ROW,"mfp-midrow",".95");

    var byId={};
    forest.trees.forEach(function(t){byId[t.id]=t;});
    var rels='<g class="mfp-rels">';
    forest.links.forEach(function(l){
      var a=byId[l.from], b=byId[l.to];
      if(l.kind==="resonance"){
        var curve=resonanceCurve(a,b);
        rels+='<path class="mfp-resonance-trail mfp-resonance-halo" d="'+curve.d+'"/>'
          +'<path class="mfp-resonance-trail" d="'+curve.d+'"/>';
        return;
      }
      var mx=(a.x+b.x)/2, my=Math.max(a.y,b.y)+16;
      if(l.kind==="response"){
        var path='M'+a.x+' '+a.y+'Q'+f(mx)+' '+f(my+13)+' '+b.x+' '+b.y;
        rels+='<g class="mfp-response-bridge" data-rel="'+l.from+'-'+l.to+'">'
          +'<path class="mfp-response-root mfp-response-root--halo" d="'+path+'"/>'
          +'<path class="mfp-response-root mfp-response-root--thread" d="'+path+'"/></g>';
        return;
      }
      rels+='<path class="mfp-rel" data-rel="'+l.from+'-'+l.to+'" d="M'+a.x+' '+a.y+'Q'+f(mx)+' '+f(my)+' '+b.x+' '+b.y
        +'" fill="none" stroke="var(--mf-line)" stroke-width="1.4" stroke-linecap="round" stroke-dasharray="3 5"/>';
    });
    rels+='</g>';

    var mid='',near='';
    forest.trees.forEach(function(t){
      var cfg=SHAPES[t.shape];
      if(t.seed!==undefined) cfg=Object.assign({},cfg,{seed:t.seed});
      /* crown centre from the template's lobe layout, not a guess */
      var ay=0;
      cfg.lobes.forEach(function(L){ay+=L[1];});
      ay=ay/cfg.lobes.length;
      var crownY=-(cfg.trunk+Math.abs(ay)*cfg.crown);
      var g='<g class="mfp-tree" data-tree="'+t.id+'" transform="translate('+t.x+' '+t.y+')">'
        +'<ellipse class="mfp-warm" cx="'+f(-6*t.s)+'" cy="3" rx="'+f(58*t.s)+'" ry="'+f(13*t.s)+'" fill="url(#mfpWarm)"/>'
        +shadow(t)
        +'<circle class="mfp-glow" cx="0" cy="'+f(crownY*t.s)+'" r="'+f(74*t.s)+'" fill="url(#mfpHalo)"/>'
        +'<g class="mfp-tree-in" transform="scale('+t.s+')">'+buildTree(cfg)
        +'<circle class="mfp-spark" cx="'+f(cfg.crown*0.42)+'" cy="'+f(crownY*0.92)+'" r="2.5" fill="var(--mf-glow)" opacity="'+f(Math.min(0.42+t.s*0.3,0.8))+'"/>'
        +'</g></g>';
      if(t.layer==="mid"){mid+=g;}else{near+=g;}
    });
    return html+'<g class="mfp-mid">'+mid+'</g>'+rels+'<g class="mfp-near">'+near+'</g>';
  }

  function renderForest(){
    mfpUid=0;
    scene.innerHTML=sceneHTML();
    hits.replaceChildren();
    var paths=document.createElementNS(SVGNS,"svg");
    paths.setAttribute("class","mfp-resonance-hits");
    paths.setAttribute("viewBox","0 0 390 844");
    paths.setAttribute("preserveAspectRatio","xMidYMid slice");
    paths.setAttribute("aria-hidden","true");
    hits.append(paths);
    var byId=new Map(forest.trees.map(tree=>[tree.id,tree]));
    forest.links.filter(link=>link.kind==="resonance").forEach(function(link){
      var curve=resonanceCurve(byId.get(link.from),byId.get(link.to));
      var path=document.createElementNS(SVGNS,"path");
      path.setAttribute("d",curve.d);
      paths.append(path);
      var button=document.createElement("button");
      button.type="button";
      button.className="mfp-resonance-target";
      button.dataset.resonance=link.from+"-"+link.to;
      button.style.left=curve.x/390*100+"%";
      button.style.top=curve.y/844*100+"%";
      button.setAttribute("aria-label","查看共鸣："+forest.stories[link.from].title+"与"+forest.stories[link.to].title);
      button.addEventListener("click",()=>showResonance(link,button));
      path.addEventListener("click",()=>showResonance(link,button));
      hits.append(button);
    });

    /* Measure each rendered tree so its tap area covers the trunk and crown. */
    forest.trees.forEach(function(t){
      var b=document.createElement("button");
      b.type="button";
      b.className="mfp-hit";
      var g=scene.querySelector('.mfp-tree[data-tree="'+t.id+'"] .mfp-tree-in');
      var bb=g?g.getBBox():null;
      var w,hh,cx,cy;
      if(bb){
        w=Math.max(bb.width*t.s+14,48);
        hh=Math.max(bb.height*t.s+14,48);
        cx=t.x+(bb.x+bb.width/2)*t.s;
        cy=t.y+(bb.y+bb.height/2)*t.s;
      }else{
        w=Math.max(48,96*t.s); hh=w*1.25; cx=t.x; cy=t.y-40*t.s;
      }
      b.style.left=(cx/390*100)+"%";
      b.style.top=(cy/844*100)+"%";
      b.style.width=(w/390*100)+"%";
      b.style.height=(hh/844*100)+"%";
      b.setAttribute("aria-label","记忆树："+forest.stories[t.id].title);
      b.dataset.pick=t.id;
      hits.appendChild(b);
    });
  }

  /* ---- state ---- */
  var ICONS={
    seed:'<svg width="13" height="13" viewBox="0 0 16 16"><path d="M8 14V7M8 7c0-2.4 1.8-4.4 4.2-4.6C12 4.9 10.3 7 8 7Zm0 0C8 4.6 6.2 2.6 3.8 2.4 4 4.9 5.7 7 8 7Z" fill="none" stroke="currentColor" stroke-width="1.2" stroke-linecap="round"/></svg>',
    link:'<svg width="13" height="13" viewBox="0 0 16 16"><path d="M2 12c2.6 0 4-1.4 4-4s1.4-4 4-4 4 1.4 4 4" fill="none" stroke="currentColor" stroke-width="1.2" stroke-linecap="round" stroke-dasharray="2.6 3"/></svg>',
    quiet:'<svg width="13" height="13" viewBox="0 0 16 16"><circle cx="8" cy="8" r="5.2" fill="none" stroke="currentColor" stroke-width="1.1" stroke-dasharray="2 3"/></svg>'
  };
  var activeId=null;
  var readingOrigin=null;

  function setActive(id){
    activeId=id;
    Array.prototype.forEach.call(scene.querySelectorAll(".mfp-tree"),function(g){
      g.classList.toggle("is-active",g.dataset.tree===id);
    });
    Array.prototype.forEach.call(scene.querySelectorAll("[data-rel]"),function(p){
      var ends=p.dataset.rel.split("-");
      p.classList.toggle("is-lit",ends.indexOf(id)>=0);
    });
    // While reading, highlight the linked tree without moving the original tag.
    if(!id||(readingOrigin&&phone.dataset.state==="read")) return;
    var t=forest.trees.find(function(tree){return tree.id===id;});
    var s=forest.stories[id];
    tagTitle.textContent="「"+s.title+"」";
    tagMeta.textContent=s.meta;
    /* measure the foliage only: the halo circle would inflate the bounds and
       push the label toward the screen centre, detaching it from its tree */
    var g=scene.querySelector('.mfp-tree[data-tree="'+id+'"]');
    var crown=g?g.querySelector(".mfp-foliage"):null;
    var sr=scene.getBoundingClientRect();
    if(crown&&sr.height){
      var br=crown.getBoundingClientRect();
      var th=tagEl.offsetHeight||60;
      var topPx=(br.top-sr.top)-th-14;
      /* nudge upward while any other tree's crown would sit behind the label */
      var others=[];
      Array.prototype.forEach.call(scene.querySelectorAll(".mfp-tree"),function(o){
        if(o.dataset.tree!==id) others.push(o.querySelector(".mfp-foliage").getBoundingClientRect());
      });
      var trunkPx=(t.x/390)*sr.width;
      var maxLeft=sr.width*0.36;
      var leftPx=Math.min(Math.max(trunkPx-10,14),maxLeft);
      var tw=tagEl.offsetWidth||150, guard=0;
      while(guard++<14){
        var L=sr.left+leftPx, Rr=L+tw, T=sr.top+topPx, B=T+th;
        var clash=others.some(function(o){
          return !(Rr<o.left||L>o.right||B<o.top||T>o.bottom);
        });
        if(!clash) break;
        topPx-=12;
        if(topPx<sr.height*0.17) break;
      }
      tagEl.style.top=(Math.max(topPx,sr.height*0.17)/sr.height*100)+"%";
      tagEl.style.left=(leftPx/sr.width*100)+"%";
      /* leader: from the label's bottom-left corner down to this tree's crown,
         so the label's owner is unambiguous even when trees sit close together */
      var finalTop=Math.max(topPx,sr.height*0.17);
      var sx=(leftPx+14)/sr.width*390;
      var sy=(finalTop+th)/sr.height*844;
      var ex=(br.left-sr.left+br.width*0.46)/sr.width*390;
      var ey=(br.top-sr.top+br.height*0.2)/sr.height*844;
      leaderPath.setAttribute("d","M"+f(sx)+" "+f(sy)
        +"Q"+f(sx)+" "+f((sy+ey)/2)+" "+f(ex)+" "+f(ey));
      leaderDot.setAttribute("cx",f(ex));
      leaderDot.setAttribute("cy",f(ey));
    }else{
      tagEl.style.top=((t.y-SHAPES[t.shape].trunk*t.s*2.5-46)/844*100)+"%";
      tagEl.style.left=Math.min(Math.max(t.x/390*100,6),36)+"%";
    }
  }

  var sheetVersion=0;
  function addStoryLink(label, open, localResponse){
    var button=document.createElement("button");
    button.type="button";
    button.className=localResponse?"mfp-related-story mfp-local-response":"mfp-related-story";
    button.textContent=label;
    button.addEventListener("click",open);
    sheetRel.appendChild(button);
    sheetRel.hidden=false;
  }

  function openSheet(id){
    var version=++sheetVersion;
    var s=forest.stories[id];
    var isPrivate=Boolean(s.recordId);
    sheetKicker.textContent=s.kicker;
    document.getElementById("mfpPrivateActions").hidden=!isPrivate;
    cta.hidden=forest!==publicForest;
    sheetTitle.textContent=s.title;
    storyDates.hidden=!isPrivate;
    if(!storyDates.hidden){
      var plantedAt=Date.parse(s.createdAt);
      document.getElementById("mfpOccurredAt").textContent=s.occurredAt||"未填写";
      document.getElementById("mfpPlantedAt").textContent=Number.isFinite(plantedAt)
        ? plantedTimeFormat.format(plantedAt) : "无记录";
    }
    showMemoryImages(storyImages,storyDates.hidden?[]:(s.images??[]),{thumbnail:true});
    sheetText.replaceChildren(...s.body.map(function(text){
      var paragraph=document.createElement("p");
      paragraph.textContent=text;
      return paragraph;
    }));
    sheetRel.innerHTML=s.rel.map(function(r){
      return '<span class="mfp-rel-row">'+ICONS[r.icon]+'<span>'+r.text+'</span></span>';
    }).join("");
    sheetRel.hidden=!s.rel.length;
    forest.links.forEach(function(link){
      if(link.kind==="resonance"||(link.from!==id&&link.to!==id)) return;
      var isOriginal=link.from===id;
      var targetId=isOriginal?link.to:link.from;
      addStoryLink((isOriginal?"读回应":"读原来的故事")+"《"+forest.stories[targetId].title+"》",function(){
        setActive(targetId);
        goState("read",true);
      });
    });
    if(forest===publicForest){
      // Only the current browser can supply these links. Public trees and stories remain preset-only.
      getPersonalForest().then(function(local){
        if(version!==sheetVersion||forest!==publicForest||activeId!==id||phone.dataset.state!=="read") return;
        local.links.filter(link=>link.kind==="response"&&link.from===id).forEach(function(link){
          addStoryLink("读本机回应《"+local.stories[link.to].title+"》",function(){
            selectSpace("mine",undefined,link.to);
          },true);
        });
        checkCta();
      }).catch(()=>{ /* Public reading remains usable when local storage is unavailable. */ });
    }
    cta.classList.remove("is-ready");
    sheetBody.scrollTop=0;
    phone.dataset.state="read";
    checkCta();
  }

  function checkCta(){
    var atEnd=sheetBody.scrollTop+sheetBody.clientHeight>=sheetBody.scrollHeight-24;
    cta.classList.toggle("is-ready",atEnd);
  }
  sheetBody.addEventListener("scroll",checkCta);

  async function goState(st,focusStory){
    if(st!=="idle"&&!forest.trees.length) return;
    var origin=readingOrigin;
    var restoreTagFocus=st==="focus"&&(origin||sheet.contains(document.activeElement));
    var firstId=forest===publicForest?"t1":forest.trees[0]?.id;
    if(st==="idle"){phone.dataset.state="idle";setActive(null);}
    else if(st==="focus"){
      setActive(origin?.id||activeId||firstId);
      phone.dataset.state="focus";
    }
    else{
      if(!activeId) setActive(firstId);
      if(forest.stories[activeId].recordId){
        var view=forest;
        var id=activeId;
        var previousState=phone.dataset.state;
        var tree=view.trees.find(function(t){return t.id===id;});
        var story;
        try{
          story=await getPersonalStory(tree.recordId);
        }catch{
          story=Object.assign({},view.stories[id],{body:["暂时读不到这段回忆，请稍后再试。"]});
        }
        if(forest!==view||activeId!==id||phone.dataset.state!==previousState) return;
        if(!story){
          if(focusStory) mineButton.focus({preventScroll:true});
          selectSpace("mine");
          return;
        }
        view.stories[id]=story;
      }
      if(!origin){
        var frame=window.frameElement;
        var scrollView=frame?.ownerDocument.defaultView||window;
        readingOrigin={id:activeId,view:scrollView,scrollX:scrollView.scrollX,scrollY:scrollView.scrollY};
        if(frame&&scrollView.matchMedia("(max-width: 700px)").matches
            &&frame.getBoundingClientRect().bottom>scrollView.innerHeight){
          frame.scrollIntoView({block:"end",behavior:"instant"});
        }
      }
      openSheet(activeId);
    }
    if(st!=="read"){
      readingOrigin=null;
      sheetVersion++;
      closeImageViewer();
      showMemoryImages(storyImages);
    }
    forestControls.forEach(function(control){control.inert=st==="read";});
    tagEl.inert=st!=="focus";
    sheet.inert=st!=="read";
    if(st==="read"&&(focusStory||readingOrigin)) sheetTitle.focus({preventScroll:true});
    if(restoreTagFocus) tagEl.focus({preventScroll:true});
    if(st==="focus"&&origin) origin.view.scrollTo({left:origin.scrollX,top:origin.scrollY,behavior:"instant"});
    Array.prototype.forEach.call(document.querySelectorAll("[data-state-pick]"),function(b){
      b.classList.toggle("is-on",b.dataset.statePick===st);
    });
  }

  hits.addEventListener("click",function(e){
    if(e.target.closest(".mfp-resonance-target,.mfp-resonance-hits")) return;
    var b=e.target.closest("[data-pick]");
    if(!b){
      if(phone.dataset.state==="focus") goState("idle");
      return;
    }
    if(phone.dataset.state==="focus"&&activeId===b.dataset.pick){goState("read",e.detail===0);return;}
    setActive(b.dataset.pick);
    phone.dataset.state="focus";
    goState("focus");
  });

  tagEl.addEventListener("click",function(e){
    if(phone.dataset.state==="focus"&&activeId) goState("read",e.detail===0);
  });
  document.getElementById("mfpClose").addEventListener("click",function(){goState("focus").then(refreshResonances);});
  document.getElementById("mfpGrip").addEventListener("click",function(){goState("focus");});
  document.getElementById("mfpScrim").addEventListener("click",function(){goState("focus");});
  intro.addEventListener("click",function(){goState("focus");});

  cta.addEventListener("click",function(){
    if(forest===publicForest&&activeId) openComposer(publicForest.stories[activeId],cta);
  });
  document.getElementById("mfpPlant").addEventListener("click",()=>openComposer());
  document.addEventListener("keydown",function(e){
    if(e.key==="Escape"&&readingOrigin&&document.getElementById("mfpComposer").hidden
        &&!e.defaultPrevented&&!document.querySelector("dialog[open]")){
      e.preventDefault();
      goState("focus");
    }
  });

  document.getElementById("mfpStateBtns").addEventListener("click",function(e){
    var b=e.target.closest("[data-state-pick]");
    if(b) goState(b.dataset.statePick,e.detail===0);
  });
  document.getElementById("mfpStyleBtns").addEventListener("click",function(e){
    var b=e.target.closest("[data-style-pick]");
    if(!b) return;
    root.dataset.style=b.dataset.stylePick;
    Array.prototype.forEach.call(document.querySelectorAll("[data-style-pick]"),function(x){
      x.classList.toggle("is-on",x===b);
    });
  });

  function setIntro(title,hint){
    introTitle.textContent=title;
    introHint.textContent=hint;
  }

  async function selectSpace(space,plantedTreeId,readId){
    var mine=space==="mine";
    if(!mine&&phone.dataset.space===space) return;
    phone.dataset.space=space;
    resonanceOpen.hidden=!mine;
    publicButton.classList.toggle("is-on",!mine);
    mineButton.classList.toggle("is-on",mine);
    publicButton.setAttribute("aria-pressed",String(!mine));
    mineButton.setAttribute("aria-pressed",String(mine));
    spaceLabel.textContent=mine?"个人记忆":"精选故事";
    if(mine&&location.hash!=="#my-forest"&&location.hash!=="#write-memory-mine"){
      history.replaceState(history.state,"","#my-forest");
    }
    if(!mine&&location.hash==="#my-forest") history.replaceState(history.state,"",location.pathname+location.search);

    goState("idle");
    if(!mine){
      forest=publicForest;
      setIntro("这里有四段别人的回忆","轻点一棵树，走近看看");
      renderForest();
      return;
    }

    var loadingForest={trees:[],stories:{},links:[]};
    forest=loadingForest;
    setIntro("正在找回你的回忆","请稍等片刻");
    renderForest();
    var personalForest;
    try{
      personalForest=await getPersonalForest();
    }catch{
      if(forest===loadingForest) setIntro("暂时读不到你的回忆","轻点「我的森林」重试");
      return;
    }
    if(forest!==loadingForest) return;

    if(!resonanceEnabled()) personalForest.links=personalForest.links.filter(link=>link.kind!=="resonance");
    forest=personalForest;
    if(personalForest.trees.length){
      setIntro("这里藏着你的回忆","轻点一棵树，走近看看");
      renderForest();
      if(readId&&personalForest.stories[readId]){
        setActive(readId);
        await goState("read",true);
        return;
      }
      if(readId) mineButton.focus({preventScroll:true});
      var planted=personalForest.trees.find(function(tree){return tree.recordId===plantedTreeId;});
      if(planted){
        activeId=planted.id;
        goState("focus");
        var tree=scene.querySelector('.mfp-tree[data-tree="'+planted.id+'"]');
        if(!matchMedia("(prefers-reduced-motion: reduce)").matches){
          tree.classList.add("is-growing");
          tree.addEventListener("animationend",function(){tree.classList.remove("is-growing");},{once:true});
        }
        hits.querySelector('[data-pick="'+planted.id+'"]').focus({preventScroll:true});
      }
    }else{
      setIntro("这片森林等着你的第一棵树","留下一段回忆，让它慢慢生长");
    }
  }

  var composer;
  async function openComposer(original,trigger){
    try{
      if(!composer){
        var module=await import("./memory-composer.js");
        if(!composer){
          composer=module.createMemoryComposer(phone,async function(id){
            await selectSpace("mine",id);
            analysis.analyze(id);
          });
        }
      }
      if(original){
        if(forest!==publicForest||activeId!==original.treeId||phone.dataset.state!=="read") return;
      }else{
        goState("idle");
      }
      await composer.open(original,trigger);
    }catch{
      goState("idle");
      setIntro("暂时打不开回忆书写","请通过本地 HTTP 地址打开后重试");
      trigger?.focus({preventScroll:true});
    }
  }

  var resonanceDialog=document.getElementById("mfpResonanceDialog");
  var resonanceOpen=document.getElementById("mfpResonanceOpen");
  var settings=document.getElementById("mfpResonanceSettings");
  var details=document.getElementById("mfpResonanceDetail");
  var confirmDelete=document.getElementById("mfpConfirmDelete");
  var editForm=document.getElementById("mfpEditTreeForm");
  var editTitle=document.getElementById("mfpEditTreeTitle");
  var editContent=document.getElementById("mfpEditTreeContent");
  var editDate=document.getElementById("mfpEditTreeDate");
  var editImagePicker=bindImagePicker(document.getElementById("mfpEditImagePicker"));
  var feedback=document.getElementById("mfpResonanceFeedback");
  var consentButton=document.getElementById("mfpResonanceConsent");
  var consentNotice=document.getElementById("mfpResonanceNotice");
  var editId;
  var resonanceOpener;
  var resonanceDirty=false;

  async function refreshResonances(){
    if(!resonanceDirty||phone.dataset.space!=="mine"||phone.dataset.state==="read") return;
    var previous=forest;
    try{
      var updated=await getPersonalForest();
      if(forest!==previous||phone.dataset.state==="read") return;
      resonanceDirty=false;
      var focusedTree=document.activeElement?.dataset.pick;
      var focusedResonance=document.activeElement?.dataset.resonance;
      if(!resonanceEnabled()) updated.links=updated.links.filter(link=>link.kind!=="resonance");
      forest=updated;
      renderForest();
      if(activeId&&forest.stories[activeId]) setActive(activeId);
      if(focusedTree) hits.querySelector('[data-pick="'+focusedTree+'"]')?.focus({preventScroll:true});
      if(focusedResonance) {
        (hits.querySelector('[data-resonance="'+focusedResonance+'"]')||resonanceOpen).focus({preventScroll:true});
      }
    }catch{
      resonanceDirty=true;
    }
  }

  var analysis=createResonanceAnalysis(()=>{
    resonanceDirty=true;
    void refreshResonances();
  },()=>{
    consentNotice.textContent="暂时无法分析共鸣。记忆可以照常保存和阅读。";
  });

  function showDialog(title,part,trigger){
    document.getElementById("mfpResonanceTitle").textContent=title;
    for(var element of [settings,details,editForm,confirmDelete]) element.hidden=element!==part;
    feedback.textContent="";
    resonanceOpener=trigger;
    resonanceDialog.showModal();
  }

  resonanceDialog.addEventListener("close",()=>{
    if(!resonanceDialog.open) editImagePicker.reset();
    if(resonanceOpener?.isConnected) resonanceOpener.focus({preventScroll:true});
    else if(phone.dataset.space==="mine") resonanceOpen.focus({preventScroll:true});
  });

  function showResonance(link,trigger){
    document.getElementById("mfpResonanceStories").textContent=
      "《"+forest.stories[link.from].title+"》和《"+forest.stories[link.to].title+"》";
    document.getElementById("mfpResonanceTheme").textContent=link.theme;
    showDialog("两段记忆的共鸣",details,trigger);
  }

  function showConsent(){
    consentButton.textContent=resonanceEnabled()?"关闭共鸣并清除关系":"同意并开启共鸣";
  }

  resonanceOpen.addEventListener("click",()=>{
    showConsent();
    showDialog("记忆共鸣",settings,resonanceOpen);
  });
  consentButton.addEventListener("click",async ()=>{
    consentButton.disabled=true;
    consentNotice.textContent="";
    try{
      await analysis.setConsent(!resonanceEnabled());
      if(resonanceEnabled()) consentNotice.textContent="已开启。共鸣会在后台分析。";
    }catch{
      consentNotice.textContent="暂时无法更新共鸣设置，请重试。";
    }finally{
      showConsent();
      consentButton.disabled=false;
      if(resonanceDialog.open) consentButton.focus();
    }
  });

  document.getElementById("mfpEditTree").addEventListener("click",event=>{
    var story=forest.stories[activeId];
    editId=forest.trees.find(tree=>tree.id===activeId).recordId;
    editTitle.value=story.title;
    editContent.value=story.body.join("\n\n");
    editDate.value=story.occurredAt?.slice(0,10)||"";
    editImagePicker.reset(story.images??[]);
    showDialog("编辑回忆",editForm,event.currentTarget);
  });
  document.getElementById("mfpDeleteTree").addEventListener("click",event=>{
    editId=forest.trees.find(tree=>tree.id===activeId).recordId;
    showDialog("删除这棵记忆树？",confirmDelete,event.currentTarget);
  });
  editForm.addEventListener("submit",async event=>{
    event.preventDefault();
    var id=editId;
    var images=editImagePicker.images;
    if(!editTitle.value.trim()||(!editContent.value.trim()&&!images.some(entry=>entry.kind==="drawing"))){
      feedback.textContent="请填写标题，并保留正文或一幅画作。";
      return;
    }
    if(editImagePicker.loading){
      feedback.textContent="照片还在读取。请稍候，或移除照片后继续。";
      return;
    }
    var submit=editForm.querySelector("button[type=submit]");
    submit.disabled=true;
    feedback.textContent="正在保存修改……";
    var tree;
    try{
      tree=await updateStory(id,{
        title:editTitle.value,content:editContent.value,occurredAt:editDate.value||null,
        images,
      });
    }catch(error){
      feedback.textContent=storageErrorMessage(error);
      submit.disabled=false;
      return;
    }
    if(!tree){
      feedback.textContent="这段记忆已不存在，原内容未改动。";
      submit.disabled=false;
      return;
    }
    resonanceDialog.close();
    try{
      await selectSpace("mine",id);
      analysis.analyze(id);
    }catch{
      consentNotice.textContent="修改已保存，但森林列表暂时无法刷新，请重新进入「我的森林」。";
    }
    feedback.textContent="修改已保存。";
    submit.disabled=false;
  });
  confirmDelete.addEventListener("click",async ()=>{
    confirmDelete.disabled=true;
    try{
      await deleteTree(editId);
      resonanceDialog.close();
      await selectSpace("mine");
      resonanceOpen.focus({preventScroll:true});
    }catch{
      feedback.textContent="暂时无法删除回忆，请重试。";
    }finally{
      confirmDelete.disabled=false;
    }
  });

  publicButton.addEventListener("click",function(){selectSpace("public");});
  mineButton.addEventListener("click",function(){selectSpace("mine");});
  root.dataset.style="night";
  var resume=/^#write-memory-(mine|public)(?:-(story-t[1-4]))?$/.exec(location.hash);
  selectSpace(resume?resume[1]:location.hash==="#my-forest"?"mine":"public");
  if(resume){
    var original=Object.values(publicForest.stories).find(story=>story.id===resume[2]);
    if(original&&resume[1]==="public"){
      setActive(original.treeId);
      goState("read").then(()=>openComposer(original,cta));
    }else{
      openComposer();
    }
  }
})();
