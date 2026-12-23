import { expect } from "@playwright/test";
import type { Locator, Page } from "@playwright/test";

import type { Settings } from "../design/system/settings-table.ts";
import { isImageRouteOf } from "../src/core/contract/file-keys.ts";
import { sequence } from "../tools/readme-images/sequence.ts";
import { HIGHLIGHT_LABEL, WHOLE_PICTURE } from "../web/src/reader-text.ts";
import { rowOf } from "./address-items.ts";
import { heldGet } from "./held-reads.ts";
import { afterTwoFrames } from "./reader-side-items.ts";
import { closeReader } from "./reading-progress-flow.ts";

const ONE_PIXEL = 1.01;

export function storedPng(page: Page, width: number, height: number) {
  return page.evaluate(
    ([w, h]) => {
      const canvas = document.createElement("canvas");
      canvas.width = w;
      canvas.height = h;
      const ink = canvas.getContext("2d");
      if (ink === null) throw new Error("Missing canvas context");
      ink.fillStyle = "magenta";
      ink.fillRect(0, 0, w, h);
      ink.clearRect(w / 8, h / 8, (3 * w) / 4, (3 * h) / 4);
      return canvas.toDataURL();
    },
    [width, height] as const,
  );
}

function pictureBox(page: Page, id: number) {
  return rowOf(page, id).locator(".it-pic");
}

async function paintedPicture(box: Locator) {
  const png = await box.screenshot({ scale: "css" });
  return box.evaluate(async (_, encoded) => {
    const bytes = Uint8Array.from(encoded);
    const bitmap = await createImageBitmap(new Blob([bytes], { type: "image/png" }));
    const { width, height } = bitmap;
    const context = new OffscreenCanvas(width, height).getContext("2d");
    if (context === null) throw new Error("Missing pixel buffer");
    context.drawImage(bitmap, 0, 0);
    bitmap.close();
    const { data } = context.getImageData(0, 0, width, height);
    let left = width;
    let top = height;
    let right = -1;
    let bottom = -1;
    for (let y = 0; y < height; y++) {
      for (let x = 0; x < width; x++) {
        const at = (y * width + x) * 4;
        if ((data[at] ?? 0) > 180 && (data[at + 1] ?? 255) < 60 && (data[at + 2] ?? 0) > 180) {
          left = Math.min(left, x);
          right = Math.max(right, x);
          top = Math.min(top, y);
          bottom = Math.max(bottom, y);
        }
      }
    }
    return { width, height, left, right, top, bottom };
  }, Array.from(png));
}

export async function checkRowPictures(
  page: Page,
  {
    social,
    avatar,
    illustrated,
  }: Readonly<{ social: number; avatar: number; illustrated: number }>,
) {
  await sequence(
    [
      [social, 600, 160],
      [avatar, 64, 64],
    ] as const,
    async ([id, width, height]) => {
      const box = pictureBox(page, id);
      const image = box.locator("img");
      await box.scrollIntoViewIfNeeded();
      await expect(image).toBeVisible();
      const painted = await paintedPicture(box);
      const scale = Math.min(1, painted.width / width, painted.height / height);
      expect(Math.abs(painted.right - painted.left + 1 - width * scale)).toBeLessThan(ONE_PIXEL);
      expect(Math.abs(painted.bottom - painted.top + 1 - height * scale)).toBeLessThan(ONE_PIXEL);
      expect(Math.abs(painted.left - (painted.width - 1 - painted.right))).toBeLessThan(ONE_PIXEL);
      expect(Math.abs(painted.top - (painted.height - 1 - painted.bottom))).toBeLessThan(ONE_PIXEL);
      await expect(image).toHaveCSS("object-fit", "scale-down");
    },
  );
  const screen = pictureBox(page, illustrated).locator("img");
  await screen.scrollIntoViewIfNeeded();
  await expect(screen).toBeVisible();
  await expect(screen).toHaveCSS("object-fit", "cover");
  await expect(screen).toHaveCSS("object-position", "0% 0%");
}

export async function checkLoadingPicture(
  page: Page,
  id: number,
  load: () => Promise<Array<string>>,
) {
  const held = heldGet();
  const url = (address: URL) => isImageRouteOf(address.pathname, id);
  await page.route(url, held.hold);
  try {
    const requests = await load();
    const box = pictureBox(page, id);
    await box.scrollIntoViewIfNeeded();
    const image = box.locator("img");
    await expect(image).toBeAttached();
    await expect(image).toBeHidden();
    const before = await box.boundingBox();
    expect(before?.height).toBeGreaterThan(0);
    const sample = await image.evaluateHandle((node) => ({
      firstFit: new Promise<string>((resolve) => {
        function frame() {
          const style = getComputedStyle(node);
          if (style.visibility === "visible") resolve(style.objectFit);
          else requestAnimationFrame(frame);
        }
        requestAnimationFrame(frame);
      }),
    }));
    held.release();
    await expect(image).toBeVisible();
    expect(await sample.evaluate(({ firstFit }) => firstFit)).toBe("scale-down");
    await sample.dispose();
    expect(await box.boundingBox()).toEqual(before);
    return requests;
  } finally {
    held.release();
    await page.unroute(url, held.hold);
  }
}

export async function expectPictureRequests(
  page: Page,
  pictures: ReadonlyArray<string>,
  images: Settings["images"],
  illustrated: number,
) {
  if (images === "on") {
    await expect
      .poll(() => pictures.filter((path) => isImageRouteOf(path, illustrated)).length)
      .toBeGreaterThan(0);
  } else {
    await page.waitForLoadState("networkidle");
    await afterTwoFrames(page);
    expect(pictures).toEqual([]);
    await expect(page.locator("article.it .it-pic")).toHaveCount(0);
  }
}

async function opened(page: Page, id: number): Promise<void> {
  await rowOf(page, id).locator(".it-open").click();
  await expect(page.locator(".reader .rd-orig .md > p").last()).toBeVisible();
}

const inText = (page: Page) => page.locator(".rd-orig .rd-media img");

const whole = (page: Page) => page.getByRole("link", { name: WHOLE_PICTURE, exact: true });

const firstParagraph = (page: Page) => page.locator(".rd-orig .md > p:visible").first();

export async function checkLeadPicture(
  page: Page,
  { plain, captioned }: Readonly<{ plain: number; captioned: number }>,
): Promise<void> {
  await opened(page, plain);
  await expect(page.locator(".rd-pic img")).toBeVisible();
  await expect(inText(page)).toBeHidden();
  const address = await page.locator(".rd-pic img").getAttribute("src");
  await expect(whole(page)).toHaveAttribute("href", address ?? "");
  const text = await firstParagraph(page).innerText();
  await firstParagraph(page).selectText();
  await page.getByRole("button", { name: HIGHLIGHT_LABEL, exact: true }).click();
  await expect(firstParagraph(page).locator("mark")).toHaveText(text);
  await page.reload();
  await expect(firstParagraph(page).locator("mark")).toHaveText(text);
  await expect(inText(page)).toBeHidden();
  await page.locator(".reader .hl-remove").click();
  await expect(page.locator(".reader .hl-entry")).toHaveCount(0);

  const pictures = (url: URL) => isImageRouteOf(url.pathname, plain);
  await page.route(pictures, (route) => route.abort());
  try {
    await page.reload();
    await expect(page.locator(".rd-orig .md > p").first(), "the picture's link").toBeVisible();
    await expect(whole(page)).toHaveCount(0);
  } finally {
    await page.unroute(pictures);
  }
  await closeReader(page);

  await opened(page, captioned);
  await expect(page.locator(".rd-pic img")).toBeVisible();
  await expect(inText(page)).toBeVisible();
  await expect(whole(page)).toHaveCount(0);
  await closeReader(page);
}
