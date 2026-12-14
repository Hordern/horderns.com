// @ts-check
/**
 * What the player is holding down right now. The game reads it; the
 * keyboard, touch buttons and tests write it. Keeping it a plain object
 * keeps the rules free of any idea of keys or screens.
 */
export class InputState {
    up = false;
    down = false;
    left = false;
    right = false;
    fire = false;
    bomb = false;

    /** Lets go of everything, for example when the window loses focus. */
    releaseAll() {
        this.up = this.down = this.left = this.right = this.fire = this.bomb = false;
    }
}
