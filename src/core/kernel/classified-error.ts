export abstract class ClassifiedError<Detail extends string> extends Error {
  readonly #detail: Detail;

  constructor(detail: Detail, message: string) {
    super(message);
    this.#detail = detail;
  }

  protected get detail(): Detail {
    return this.#detail;
  }
}
