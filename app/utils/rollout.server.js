import { env } from "node:process";
import { roadmapEnabledForShop } from "./launch-mode.js";

export const roadmapForShop = shop => roadmapEnabledForShop(shop, env);
