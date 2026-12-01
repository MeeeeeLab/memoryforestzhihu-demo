// The renderer consumes this same shape for presets and browser-local records.
export function createForest(trees, stories, responses = []) {
  const candidates = new Map(stories.map(story => [story.treeId, story]));
  const storiesByTree = Object.create(null);
  const readableTrees = trees.filter(tree => {
    const story = candidates.get(tree.id);
    if (!story || story.id !== tree.storyId) return false;
    storiesByTree[tree.id] = story;
    return true;
  });
  const seen = new Set();
  const links = responses.filter(({ from, to }) => {
    if (from === to || !storiesByTree[from] || !storiesByTree[to]) return false;
    const pair = JSON.stringify([from, to].sort());
    if (seen.has(pair)) return false;
    seen.add(pair);
    return true;
  });
  return { trees: readableTrees, stories: storiesByTree, links };
}

export function getPresetForest() {
  /* ---------- forest layout (hand-placed, not random) ---------- */
  const trees=[
    {id:"t4",shape:"twin",  x:56, y:566, s:0.9,  layer:"near"},
    {id:"t2",shape:"lean",  x:304,y:556, s:0.98, layer:"near"},
    {id:"t3",shape:"column",x:204,y:620, s:0.92, layer:"near"},
    {id:"t1",shape:"broad", x:98, y:700, s:1.18, layer:"near"}
  ];
  const responses=[{id:"response-t1-t3",from:"t1",to:"t3"}];

  const stories={
    t1:{title:"外婆家的那口井",season:"夏",meta:"夏 · 旁边长出 1 棵树",
      kicker:"精选故事 01",
      body:["老房子的院子里有一口井，井口被绳子磨出了很深的沟。",
            "夏天最热的那几天，外婆会把西瓜装在网兜里吊下去。到了傍晚拉上来，绳子是湿的，瓜皮上还挂着一层凉气。",
            "后来院子拆了，井被填掉。我至今记得那股从井口往上冒的、带土味的凉。"],
      rel:[{icon:"seed",text:"这段回忆唤起了另一段往事"}]},
    t2:{title:"晒谷场的傍晚",season:"秋",meta:"秋 · 还没有人回应",
      kicker:"精选故事 02",
      body:["晒谷场很大，谷子摊开来有半个操场。",
            "傍晚要抢在起风之前把谷子堆起来。木耙推过地面是沙沙的声音，大人们不说话，只有耙子响。",
            "收完以后天就黑了，谷堆还是温的，我靠在上面睡着过一次。"],
      rel:[{icon:"quiet",text:"还没有人在旁边种树"}]},
    t3:{title:"井台边洗头发的那个下午",season:"夏",meta:"夏 · 回应了「外婆家的那口井」",
      kicker:"精选故事 03",
      body:["读到那口井，我想起我家门口也有一个井台。",
            "母亲在那里给我洗头发，水是直接从井里提上来的，浇到后颈上整个人会抖一下。她说凉水洗了头发黑。",
            "井台的石头被磨得很滑，站上去要先用脚试一下。"],
      rel:[{icon:"link",text:"这段往事是读完另一棵树后想起的"}]},
    t4:{title:"开往县城的末班车",season:"冬",meta:"冬 · 还没有人回应",
      kicker:"精选故事 04",
      body:["末班车五点半开，天已经擦黑了。",
            "车窗上结了一层霜，要用指甲刮开一小块才能看见外面。外面什么都没有，只有一排一排往后退的树。",
            "我总是坐最后一排，因为那里的暖气最热。"],
      rel:[{icon:"quiet",text:"还没有人在旁边种树"}]}
  };
  // Each read owns its own fixtures, including nested story content.
  return createForest(
    trees.map(tree => ({ ...tree, storyId: "story-" + tree.id, source: "preset" })),
    Object.entries(stories).map(([treeId, story]) => ({
      ...story, id: "story-" + treeId, treeId,
    })),
    responses,
  );
}
