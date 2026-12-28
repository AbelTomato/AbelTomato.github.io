import { type ImageMetadata } from "astro";

const avatarImages = import.meta.glob<{ default: ImageMetadata }>(
  "../assets/avatars/*.{jpg,png}",
  { eager: true },
);
const coverImages = import.meta.glob<{ default: ImageMetadata }>(
  "../assets/covers/*.{jpg,png}",
  { eager: true },
);

export interface Friend {
  name: string;
  description: string;
  url: string;
  avatar: ImageMetadata;
  cover: ImageMetadata;
}

const getImg = (
  map: Record<string, { default: ImageMetadata }>,
  name: string,
) => {
  const path = Object.keys(map).find((p) => p.includes(name));
  if (!path) throw new Error(`找不到图片：${name}`);
  return map[path].default;
};

export const friendsList: Friend[] = [
  {
    name: "Misuzu0010",
    description: "SZTU传奇galgame王，怀揣游戏开发梦之人，深圳一条区",
    url: "https://misuzu0010.github.io/",
    avatar: getImg(avatarImages, "lpl"),
    cover: getImg(coverImages, "lpl"),
  },
  {
    name: "神奇的马桶盖",
    description: "SZU最高的山，最长的河，金融数学计算机三修，精力无限之人",
    url: "https://peixuan-blog.vercel.app/",
    avatar: getImg(avatarImages, "lpx"),
    cover: getImg(coverImages, "lpx"),
  },
  {
    name: "独立寒秋",
    description: "润走跑路宣传大使，致力于研究大模型微调等领域，我在学校最得力的内应",
    url: "https://tiantingnote.com/",
    avatar: getImg(avatarImages, "wys"),
    cover: getImg(coverImages, "wys"),
  },
  {
    name: "Coast",
    description: "软件学社学长，绩点各种竞赛全能大佬",
    url: "https://coast23.github.io",
    avatar: getImg(avatarImages, "coast"),
    cover: getImg(coverImages, "coast"),
  },
  {
    name: "无止境",
    description: "软件学社学长，专注客户端和Android开发",
    url: "https://baakarshan.github.io/",
    avatar: getImg(avatarImages, "wzj"),
    cover: getImg(coverImages, "wzj"),
  },
  {
    name: "Linjer",
    description: "软工学长，因对算法的热情而相聚",
    url: "https://lymerinblog.z7.web.core.windows.net/zh-cn/",
    avatar: getImg(avatarImages, "linjer"),
    cover: getImg(coverImages, "linjer"),
  },
  {
    name: "两只鸽子",
    description: "学社同级同学",
    url: "https://hatoya-doublepigeonblog.pages.dev/",
    avatar: getImg(avatarImages, "hatoya"),
    cover: getImg(coverImages, "hatoya"),
  },
  {
    name: "Slient-Sure",
    description: "学社转到计科的学长，同样算法竞赛大佬",
    url: "https://silent-sure.github.io/",
    avatar: getImg(avatarImages, "jyt"),
    cover: getImg(coverImages, "jyt"),
  },
];
