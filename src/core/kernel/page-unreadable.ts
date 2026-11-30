export class PageUnreadable extends Error {
  constructor() {
    super("the page exceeds the article reader limits");
  }
}
