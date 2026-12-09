import ModelCollection from "../ModelCollection";
import ModelObject, { live, verbose } from "../ModelObject";

import DirectDisplay from "./directDisplay";
import Driver from "./Driver";

export class BoardClosedLoop extends ModelObject {
    points: number = 0;
    runs: number = 0;
}

export enum BoardState {
    unknown = "unknown",
    flashing = "flashing",
    flashFailed = "flashFailed",
    resetting = "resetting",
    running = "running",
    timedOut = "timedOut"
}

export class InductiveSensor extends ModelObject {
    // still empty
}

export class MinMaxCurrent extends ModelObject {
    @live current: number = 0;
    min: number = 0;
    max: number = 0;
}

export class Board extends ModelObject {
    constructor() {
        super();
        ModelObject.wrapModelCollectionProperty(this, "drivers", Driver);
        ModelObject.wrapModelProperty(this, "mcuTemp", MinMaxCurrent);
        ModelObject.wrapModelProperty(this, "v12", MinMaxCurrent);
        ModelObject.wrapModelProperty(this, "vIn", MinMaxCurrent);
    }

    canAddress: number | null = null;
    @live drivers: ModelCollection<Driver> | null = null;
    firmwareDate: string = "";
    firmwareFileName: string = "";
    firmwareVersion: string = "";
    @live freeRam: number | null = null;
    maxMotors: number = 0;
    @live mcuTemp: MinMaxCurrent | null = null;
    name: string = "";
    shortName: string = "";
    @verbose uniqueId: string | null = null;
    @live v12: MinMaxCurrent | null = null;
    @live vIn: MinMaxCurrent | null = null;
}

export class MainBoard extends Board {
    constructor() {
        super();
        ModelObject.wrapModelProperty(this, "directDisplay", DirectDisplay);
    }

    directDisplay: DirectDisplay | null = null;
    firmwareName: string = "";
    @verbose iapFileNameSBC: string | null = null;
    @verbose iapFileNameSD: string | null = null;
    @verbose maxHeaters: number = 0;
    @verbose supportsDirectDisplay: boolean = false;
    @verbose wifiFirmwareFileName: string | null = null;
}

export class ExpansionBoard extends Board {
    constructor() {
        super();
        ModelObject.wrapModelProperty(this, "closedLoop", BoardClosedLoop);
        ModelObject.wrapModelProperty(this, "inductiveSensor", InductiveSensor);
    }

    bootloaderVersion: string = "";
    closedLoop: BoardClosedLoop | null = null;
    inductiveSensor: InductiveSensor | null = null;
    interface: number | null = null;
    state: BoardState = BoardState.unknown;
    timeout: number = 10;
}

export default Board

/**
 * Create the board instance for a given index. The first item is always the mainboard,
 * every other item is an expansion board connected over CAN
 * @param index Index in the boards array
 * @returns New board instance
 */
export function getBoard(index: number): Board {
    return (index === 0) ? new MainBoard() : new ExpansionBoard();
}

export * from "./directDisplay"
export * from "./Driver"
