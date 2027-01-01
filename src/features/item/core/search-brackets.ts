const BRACKETS_MAX = 1000;

export class OpenBrackets {
  private readonly images: Array<boolean> = [];
  private beyond = 0;
  private dead = 0;

  open(image: boolean): void {
    if (this.images.length < BRACKETS_MAX) this.images.push(image);
    else this.beyond += 1;
  }

  close(): "image" | "link" | null {
    if (this.beyond > 0) {
      this.beyond -= 1;

      return null;
    }

    const image = this.images.pop();
    const alive = image === true || (image === false && this.images.length >= this.dead);

    this.dead = Math.min(this.dead, this.images.length);
    if (!alive) return null;

    return image ? "image" : "link";
  }

  linked(): void {
    this.dead = this.images.length;
  }
}
