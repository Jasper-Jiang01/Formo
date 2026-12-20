// Each roll is a local brief. Only its text enters the normal exploration pipeline.
export const inspirationOptions = {
  主体: ["一座漂浮的温室", "机械水母", "云朵耳机", "一只邮差狐狸", "掌心里的城市", "月球咖啡车", "深海唱片机", "一双长出翅膀的球鞋"],
  风格: ["复古未来主义", "日系微缩摄影", "剪纸拼贴", "野兽派平面设计", "超现实广告摄影", "木刻版画", "定格动画", "极简静物摄影"],
  材质: ["磨砂玻璃", "拉丝银铝", "柔软绒毛", "透明树脂", "手工陶土", "虹彩薄膜", "回收瓦楞纸", "发光冰晶"],
  配色: ["深海蓝与荧光绿", "珊瑚橙与雾白", "松石绿与金黄", "紫罗兰与银灰", "碳黑与樱粉", "牛油果绿与奶油白", "钴蓝与朱红"],
  场景: ["废弃的太空站", "凌晨的自助洗衣店", "暴雨后的天台", "无边盐湖", "深海植物园", "红色沙丘", "雪夜便利店", "阳光穿过的旧车厢"],
};
export type InspirationField = keyof typeof inspirationOptions;
export const inspirationFields = Object.keys(inspirationOptions) as InspirationField[];
export interface Inspiration {
  values: Record<InspirationField, string>;
  locked: InspirationField[];
}

export function rollInspiration(previous?: Inspiration, random = Math.random): Inspiration {
  const values = {} as Inspiration["values"];
  for (const field of inspirationFields) {
    const last = previous?.values[field];
    const choices = inspirationOptions[field].filter((item) => item !== last);
    values[field] = last && previous?.locked.includes(field)
      ? last : choices[Math.floor(random() * choices.length)]!;
  }
  return { values, locked: previous?.locked ?? [] };
}

export function inspirationText({ values: v }: Inspiration) {
  return `以${v.主体}为主体，置于${v.场景}，采用${v.风格}，突出${v.材质}的质感，配色使用${v.配色}。`;
}
