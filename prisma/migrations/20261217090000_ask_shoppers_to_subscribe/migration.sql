-- Whether signed-in shoppers are offered "Email me about my saved items" on the storefront.
ALTER TABLE "Settings" ADD COLUMN "marketingAskShoppers" BOOLEAN NOT NULL DEFAULT true;
