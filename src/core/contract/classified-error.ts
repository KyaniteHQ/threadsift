export abstract class ClassifiedError<Detail extends string> extends Error {
  readonly detail: Detail;

  constructor(detail: Detail, message: string = detail) {
    super(message);
    this.detail = detail;
  }
}
