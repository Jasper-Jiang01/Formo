import { expect, test } from "@playwright/test";

test("工作台首页保留场景模板，项目密度、列表与搜索可切换", async ({ page }) => {
  await page.setViewportSize({ width: 1024, height: 720 });
  await page.addInitScript(() => {
    const projects = Array.from({ length: 14 }, (_, i) => ({
      id: String(i),
      name: "设计草稿 " + (i + 1),
      template: "blank",
      createdAt: 100,
      updatedAt: 1000 - i,
      nodeCount: 2,
      accent: "#6247EF",
    }));
    localStorage.setItem("altera_projects_index_v1", JSON.stringify(projects));
  });
  await page.goto("/#/workspace");
  const main = page.getByRole("main");
  await expect(main.getByRole("heading", { level: 2 })).toHaveText(["场景模板", "最近项目"]);
  const templates = main.getByRole("region", { name: "场景模板" });
  await expect(
    templates.getByRole("button", { name: /展览海报|产品摄影|角色设计|图标配色/ }),
  ).toHaveCount(4);
  const projects = main.getByRole("article");
  await expect(projects).toHaveCount(12);
  await expect(projects.last()).toBeInViewport({ ratio: 1 });
  const firstRowCount = () =>
    projects.evaluateAll((items) => {
      const top = items[0].getBoundingClientRect().top;
      return items.filter((item) => item.getBoundingClientRect().top === top).length;
    });
  const range = main.getByRole("slider", { name: "每行项目数" });
  await expect.poll(firstRowCount).toBe(4);
  await range.press("ArrowRight");
  await expect.poll(firstRowCount).toBe(5);
  await main.getByRole("button", { name: "列表视图" }).click();
  await expect(range).toBeHidden();
  await expect.poll(firstRowCount).toBe(1);
  await main.getByRole("button", { name: "网格视图" }).click();
  await expect.poll(firstRowCount).toBe(5);
  await range.press("Home");
  await expect.poll(firstRowCount).toBe(3);
  const search = main.getByRole("textbox", { name: "搜索项目" });
  await search.fill("草稿 14");
  await expect(projects).toHaveCount(1);
  await expect(projects.first()).toContainText("设计草稿 14");
  await search.press("Escape");
  await page.setViewportSize({ width: 320, height: 720 });
  await expect(templates).toBeVisible();
  await expect(range).toBeHidden();
  await expect.poll(firstRowCount).toBe(2);
  expect(await main.evaluate((el) => el.scrollWidth <= el.clientWidth)).toBe(true);
});
