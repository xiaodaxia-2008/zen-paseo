import { defineTranslations } from "@getpaseo/plugin/client";

export const translations = defineTranslations({
  resources: {
    en: {
      showMore: "Show {{count}} more",
      showFewer: "Show fewer",
    },
    "zh-CN": {
      showMore: "再显示 {{count}} 个",
      showFewer: "收起",
    },
    "zh-Hans": {
      showMore: "再显示 {{count}} 个",
      showFewer: "收起",
    },
  },
});
