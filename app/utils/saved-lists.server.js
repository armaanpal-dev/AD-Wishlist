import { randomBytes } from "node:crypto";
import { findOrMergeWishlist, withWishlistLock } from "./wishlist-store.server";

export function validateListAction(body) {
  if (!body || typeof body !== "object" || typeof body.sessionId !== "string" || !/^[\w-]{20,128}$/.test(body.sessionId)) throw new Response("Invalid session", { status: 400 });
  if (!["create", "rename", "delete", "add", "remove", "publish", "private", "rotate"].includes(body.action)) throw new Response("Invalid list action", { status: 400 });
  if (body.action !== "create" && (typeof body.listId !== "string" || body.listId.length > 128 || !body.listId)) throw new Response("List required", { status: 400 });
  if (["create", "rename"].includes(body.action) && (typeof body.name !== "string" || !body.name.trim() || body.name.trim().length > 80)) throw new Response("Name must contain 1 to 80 characters", { status: 400 });
  if (["add", "remove"].includes(body.action) && (typeof body.itemId !== "string" || !body.itemId || body.itemId.length > 128)) throw new Response("Item required", { status: 400 });
  if (body.action === "add" && (!Number.isInteger(body.desired ?? 1) || (body.desired ?? 1) < 1 || (body.desired ?? 1) > 100)) throw new Response("Quantity must be 1 to 100", { status: 400 });
  if (body.action === "create" && body.kind && !["favorites", "wedding", "bridal", "birthday", "baby", "gift"].includes(body.kind)) throw new Response("Invalid list type", { status: 400 });
}

export async function updateSavedList(shop, customerId, body) {
  validateListAction(body);
  return withWishlistLock(shop, async tx => {
    const owner = await findOrMergeWishlist(tx, shop, customerId, body.sessionId, true);
    await tx.wishlist.update({ where: { id: owner.id }, data: { updatedAt: new Date() } });
    if (body.action === "create") {
      if (await tx.savedList.count({ where: { wishlistId: owner.id } }) >= 30) throw new Response("Maximum 30 lists", { status: 400 });
      return tx.savedList.create({ data: { wishlistId: owner.id, name: body.name.trim(), kind: body.kind || "favorites", shareToken: randomBytes(24).toString("hex") } });
    }
    const list = await tx.savedList.findFirst({ where: { id: body.listId, wishlistId: owner.id } });
    if (!list) throw new Response("List not found", { status: 404 });
    if (body.action === "delete") return tx.savedList.delete({ where: { id: list.id } });
    if (["add", "remove"].includes(body.action)) {
      const item = await tx.wishlistItem.findFirst({ where: { id: body.itemId, wishlistId: owner.id } });
      if (!item) throw new Response("Saved item not found", { status: 404 });
      if (body.action === "remove") return tx.savedListEntry.deleteMany({ where: { listId: list.id, itemId: item.id } });
      const existing = await tx.savedListEntry.findUnique({ where: { listId_itemId: { listId: list.id, itemId: item.id } } });
      if (!existing && await tx.savedListEntry.count({ where: { listId: list.id } }) >= 100) throw new Response("Maximum 100 items per list", { status: 400 });
      return tx.savedListEntry.upsert({ where: { listId_itemId: { listId: list.id, itemId: item.id } }, update: { desired: body.desired ?? 1 }, create: { listId: list.id, itemId: item.id, desired: body.desired ?? 1 } });
    }
    const updates = body.action === "rename" ? { name: body.name.trim() } : body.action === "publish" ? { visibility: "public" } : body.action === "private" ? { visibility: "private", shareToken: randomBytes(24).toString("hex") } : { shareToken: randomBytes(24).toString("hex") };
    return tx.savedList.update({ where: { id: list.id }, data: updates });
  });
}
