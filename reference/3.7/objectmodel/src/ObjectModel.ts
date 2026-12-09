import ModelCollection from "./ModelCollection";
import ModelDictionary from "./ModelDictionary";
import ModelObject, { live } from "./ModelObject";

import Board, { getBoard } from "./boards";
import Directories from "./directories";
import Fan from "./fans";
import Heat from "./heat";
import InputChannel from "./inputs/InputChannel";
import Job from "./job";
import Limits from "./limits";
import Message from "./messages";
import Move from "./move";
import Network from "./network";
import Plugin from "./plugins";
import SBC from "./sbc";
import Sensors from "./sensors";
import Spindle from "./spindles";
import State from "./state";
import Tool from "./tools";
import Volume from "./volumes";
import LedStrip from "./ledStrips";

/**
 * Refer to the DSF/RRF documentation for descriptions of the object model fields
 */
export class ObjectModel extends ModelObject {
    constructor() {
        super();
		ModelObject.wrapModelProperty(this, "sbc", SBC);
    }

    /**
     * A payload handed to the root always covers a subset of the top-level keys rather than the whole model,
     * so authoritative reconstruction has to start one level below it
     */
    static override readonly resetsMissingProperties: boolean = false;

	@live readonly boards: ModelCollection<Board> = new ModelCollection(Board, getBoard);
	readonly directories: Directories = new Directories();
	@live readonly fans: ModelCollection<Fan | null> = new ModelCollection(Fan);
	readonly global: ModelDictionary<any> = new ModelDictionary(false);
	@live readonly heat: Heat = new Heat();
	@live readonly inputs: ModelCollection<InputChannel | null> = new ModelCollection(InputChannel);
	@live readonly job: Job = new Job();
	readonly ledStrips: ModelCollection<LedStrip | null> = new ModelCollection(LedStrip);
	readonly limits: Limits = new Limits();
	readonly messages: ModelCollection<Message> = new ModelCollection(Message);         // must be manually cleared after updates
	@live readonly move: Move = new Move();
	readonly network: Network = new Network();
	readonly plugins: ModelDictionary<Plugin> = new ModelDictionary(true, Plugin);
	sbc: SBC | null = null;
	@live readonly sensors: Sensors = new Sensors();
	@live readonly spindles: ModelCollection<Spindle | null> = new ModelCollection(Spindle);
	@live readonly state: State = new State();
	@live readonly tools: ModelCollection<Tool | null> = new ModelCollection(Tool);
	readonly volumes: ModelCollection<Volume> = new ModelCollection(Volume);
}

export default ObjectModel;
