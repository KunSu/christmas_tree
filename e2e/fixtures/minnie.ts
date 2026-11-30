import type { Tree } from "../../src/tree/types";

/**
 * The family tree as master renders it (public/assets/photos/photos.json),
 * in the shape the database will hold: signatures split off as "\n -- <name>".
 * Photos 8 and 10 keep their irregular hand-written signature inside the
 * message. Listed in reverse on purpose: rendering must order by position.
 */
export const minnieTree: Tree = {
  slug: "minnie",
  name: null,
  preset: "classic",
  photos: [
    {id: "minnie-18", position: 18, thumbUrl: "/assets/photos/18.jpg", fullUrl: "/assets/photos/18.jpg", message: "我们要记住自己原本的模样\n要先照顾好自己\n才能照顾好宝宝喔", signature: "Kun", date: "2023-12-16"},
    {id: "minnie-17", position: 17, thumbUrl: "/assets/photos/17.jpg", fullUrl: "/assets/photos/17.jpg", message: "卸货前的温柔", signature: "Kun", date: "2023-12-17"},
    {id: "minnie-16", position: 16, thumbUrl: "/assets/photos/16.jpg", fullUrl: "/assets/photos/16.jpg", message: "我们的宇轩出生啦\n希望崽健健康康少闹腾\n快快睡整觉\n让爸妈可以休息休息", signature: "Kun", date: "2023-12-18"},
    {id: "minnie-15", position: 15, thumbUrl: "/assets/photos/15.jpg", fullUrl: "/assets/photos/15.jpg", message: "宝宝终于百日啦\n关关难过关关过\n一切都会慢慢变好起来", signature: "Kun", date: "2023-12-19"},
    {id: "minnie-14", position: 14, thumbUrl: "/assets/photos/14.jpg", fullUrl: "/assets/photos/14.jpg", message: "我们的新日常\n充满了无序、混乱和疲惫\n但还是开心快乐", signature: "Kun", date: "2023-12-20"},
    {id: "minnie-13", position: 13, thumbUrl: "/assets/photos/13.jpg", fullUrl: "/assets/photos/13.jpg", message: "第一次带崽出去看风景\n虽然崽睡了一路\n你也看着崽看了一路\n但希望你还是可以\n多多欣赏外面的风景", signature: "Kun", date: "2023-12-21"},
    {id: "minnie-12", position: 12, thumbUrl: "/assets/photos/12.jpg", fullUrl: "/assets/photos/12.jpg", message: "有崽崽之后的第一次忘崽约会\n纯看照片真的看不出来你生了娃\n一切都很不容易但也很开心", signature: "Kun", date: "2023-12-22"},
    {id: "minnie-11", position: 11, thumbUrl: "/assets/photos/11.jpg", fullUrl: "/assets/photos/11.jpg", message: "全家一起祝节日快乐", signature: "Cheng", date: "2023-12-23"},
    {id: "minnie-10", position: 10, thumbUrl: "/assets/photos/10.jpg", fullUrl: "/assets/photos/10.jpg", message: "jojo祝mini姨姨圣诞快乐 -- Cheng", signature: null, date: "2023-12-24"},
    {id: "minnie-9", position: 9, thumbUrl: "/assets/photos/9.jpg", fullUrl: "/assets/photos/9.jpg", message: "Minnie圣诞快乐！\n第一个当妈妈的圣诞节，辛苦又甜。\n愿你多点睡眠、少点忙乱，\n和小宝贝一起过一个暖暖的节日", signature: "Nicole", date: "2023-12-25"},
    {id: "minnie-8", position: 8, thumbUrl: "/assets/photos/8.jpg", fullUrl: "/assets/photos/8.jpg", message: "从上一张照片里的“娃娃”\n到现在怀里的真的baby\n这一路你真的好棒！！\n  -- 秋婷", signature: null, date: "2023-12-25"},
    {id: "minnie-7", position: 7, thumbUrl: "/assets/photos/7.jpg", fullUrl: "/assets/photos/7.jpg", message: "明明是去年的照片\n却总觉得像前不久才拍的\n时间真的过得好快\n希望你像照片里一样\n也一直这么好运连连\n运气爆棚！！", signature: "秋婷", date: "2023-12-24"},
    {id: "minnie-6", position: 6, thumbUrl: "/assets/photos/6.jpg", fullUrl: "/assets/photos/6.jpg", message: "旻旻是个无微无至的妈妈", signature: "符教授", date: "2023-12-23"},
    {id: "minnie-5", position: 5, thumbUrl: "/assets/photos/5.jpg", fullUrl: "/assets/photos/5.jpg", message: "旻旻是个快乐的妈妈", signature: "符教授", date: "2023-12-22"},
    {id: "minnie-4", position: 4, thumbUrl: "/assets/photos/4.jpg", fullUrl: "/assets/photos/4.jpg", message: "旻旻是个温柔的妈妈", signature: "符教授", date: "2023-12-21"},
    {id: "minnie-3", position: 3, thumbUrl: "/assets/photos/3.jpg", fullUrl: "/assets/photos/3.jpg", message: "旻旻是个成功的妈妈", signature: "符教授", date: "2023-12-20"},
    {id: "minnie-2", position: 2, thumbUrl: "/assets/photos/2.jpg", fullUrl: "/assets/photos/2.jpg", message: "妈妈给的力量", signature: "符教授", date: "2023-12-24"},
    {id: "minnie-1", position: 1, thumbUrl: "/assets/photos/1.jpg", fullUrl: "/assets/photos/1.jpg", message: "这温馨的瞬间，心都要化了.", signature: "黄开云", date: "2023-12-25"},
  ],
};
