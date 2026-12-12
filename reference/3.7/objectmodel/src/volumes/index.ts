import ModelObject, { verbose } from "../ModelObject";

export class Volume extends ModelObject {
    capacity: number | bigint | null = null;
    freeSpace: number | bigint | null = null;
    mounted: boolean = false;
    name: string | null = null;
    openFiles: boolean | null = null;
    partitionSize: number | bigint | null = null;
    @verbose path: string | null = null;
    speed: number | null = null;
}

export default Volume
