import ModelCollection from "../ModelCollection";
import ModelObject, { live, obsolete } from "../ModelObject";
import Build from "./Build";
import GCodeFileInfo from "./GCodeFileInfo";

export class Layer extends ModelObject {
    duration: number = 0;
    /**
     * @deprecated use filamentUsage instead
     */
    @obsolete filament: Array<number> = new Array<number>();
    filamentUsage: number = 0;
    fractionPrinted: number = 0;
    height: number = 0;
    temperatures: Array<number | null> = new Array<number | null>();
}

export class TimesLeft extends ModelObject {
    @live filament: number | null = null;
    @live file: number | null = null;
    @live slicer: number | null = null;
    @live toPause: number | null = null;
}

export class Job extends ModelObject {
    constructor() {
        super();
        ModelObject.wrapModelProperty(this, "build", Build);
    }

    @live build: Build | null = null;
    @live duration: number | null = null;
    readonly file: GCodeFileInfo = new GCodeFileInfo();
    @live filePosition: number | bigint | null = null;
    lastDuration: number | null = null;
    lastFileName: string | null = null;
    lastFileAborted: boolean = false;
    lastFileCancelled: boolean = false;
    lastFileSimulated: boolean = false;
    lastWarmUpDuration: number | null = null;
    @live layer: number | null = null;
    readonly layers: ModelCollection<Layer> = new ModelCollection(Layer);
    @live layerTime: number | null = null;
    @live pauseDuration: number | null = null;
    @live rawExtrusion: number | null = null;
    @live readonly timesLeft: TimesLeft = new TimesLeft();
    @live warmUpDuration: number | null = null;
}

export default Job

export * from "./Build"
export * from "./GCodeFileInfo"
export * from "./ThumbnailInfo"
