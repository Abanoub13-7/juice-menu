/**
 * The page a console is showing, so the shop's own title effect does not overwrite it.
 *
 * ShopContext sets the tab title from the shop whenever its state changes, which happens
 * after a page has already named itself. The page leaves its name here and the shop's
 * effect puts it in front of the shop name, so the title survives a background refresh.
 */
let page: string | null = null

export function setPageTitle(pageName: string | null) {
  page = pageName
}

export function getPageTitle(): string | null {
  return page
}
