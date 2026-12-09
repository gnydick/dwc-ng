import { ModelCollection } from "./index";

/**
 * Fields an object model query asked for, see {@link Authoritative}
 */
export interface QueryScope {
    /**
     * Whether only live fields were queried (rr_model flag f)
     */
    live: boolean;

    /**
     * Whether fields flagged as verbose were included (rr_model flag v)
     */
    verbose: boolean;

    /**
     * Whether fields flagged as obsolete were included (rr_model flag o)
     */
    obsolete: boolean;
}

/**
 * How complete the data passed to an update is. False marks a patch that leaves missing properties alone. Anything else
 * marks a complete snapshot of everything the query asked for, so that properties in its scope that are missing from it
 * are known to be null; true stands for a query of all fields, verbose and obsolete ones included
 */
export type Authoritative = boolean | QueryScope;

/**
 * Interface for updating model objects using JSON data
 */
export interface IModelObject {
    /**
     * Update this instance from the given data
     * @param jsonElement JSON data to upgrade this instance from
     * @param authoritative Whether and for which fields the given data is a complete snapshot of this instance and
     * everything below it, see {@link Authoritative}
     * @returns Updated instance (may not equal the original instance)
     */
    update(jsonElement: any, authoritative?: Authoritative): IModelObject | null;
}

/**
 * Flags of an object model field matching the RRF object model table entry flags
 */
const enum FieldFlags {
    live = 1,
    verbose = 2,
    obsolete = 4
}

/**
 * Flags of the annotated fields, per model object class
 */
const fieldFlags = new WeakMap<Function, Map<string, number>>();

/**
 * Create a field decorator recording the given flag for the decorated field
 * @param flag Flag to record
 * @returns Field decorator
 */
function flagDecorator(flag: FieldFlags): (value: undefined, context: ClassFieldDecoratorContext) => void {
    return function (_value: undefined, context: ClassFieldDecoratorContext): void {
        const name = String(context.name);
        context.addInitializer(function (this: unknown) {
            const modelClass = (this as object).constructor;
            let flags = fieldFlags.get(modelClass);
            if (flags === undefined) {
                flags = new Map<string, number>();
                fieldFlags.set(modelClass, flags);
            }
            flags.set(name, (flags.get(name) ?? 0) | flag);
        });
    };
}

/**
 * Marks a field that RRF reports in live queries (entry flag live or liveNotPanelDue)
 */
export const live = flagDecorator(FieldFlags.live);

/**
 * Marks a field that RRF reports only when verbose fields are requested (entry flag verbose)
 */
export const verbose = flagDecorator(FieldFlags.verbose);

/**
 * Marks a field that RRF reports only when obsolete fields are requested (entry flag obsolete)
 */
export const obsolete = flagDecorator(FieldFlags.obsolete);

/**
 * Check if a query of the given scope reports the given field
 * @param instance Instance the field belongs to
 * @param key Name of the field
 * @param authoritative Scope of the query
 */
function isReported(instance: object, key: string, authoritative: Authoritative): boolean {
    if (authoritative === true) {
        return true;
    }
    if (!authoritative) {
        return false;
    }
    const flags = fieldFlags.get(instance.constructor)?.get(key) ?? 0;
    return (!authoritative.live || (flags & FieldFlags.live) !== 0)
        && (authoritative.verbose || (flags & FieldFlags.verbose) === 0)
        && (authoritative.obsolete || (flags & FieldFlags.obsolete) === 0);
}

/**
 * Names of the properties that default to null, per model object class. Queried from a pristine instance because
 * TS types are gone at runtime, so a null default is the only remaining evidence that a property may hold null
 */
const nullableProperties = new WeakMap<Function, Set<string>>();

/**
 * Get the names of the properties of the given instance's class that may hold null
 * @param instance Instance to inspect the class of
 */
function getNullableProperties(instance: object): Set<string> {
    let result = nullableProperties.get(instance.constructor);
    if (result === undefined) {
        result = new Set<string>();
        try {
            for (const [key, value] of Object.entries(new (instance.constructor as { new(): object })())) {
                if (value === null) {
                    result.add(key);
                }
            }
        } catch (e) {
            // A class that cannot be constructed without arguments simply opts out of null reconstruction
            if (process.env.NODE_ENV !== "production") {
                console.warn(`Failed to determine nullable properties of ${instance.constructor.name}`, e);
            }
        }
        nullableProperties.set(instance.constructor, result);
    }
    return result;
}

/**
 * Check whether a given value provides model update functionality
 * @param value Value to check
 */
export function isModelObject(value: any): value is IModelObject {
    return (value instanceof Object) && (value as IModelObject).update !== undefined;
}

/**
 * Base class for object model classes
 */
export abstract class ModelObject implements IModelObject {
    /**
     * Whether an authoritative update may reset the properties of this class that are missing from it.
     * Set to false where an instance never receives a complete snapshot of itself. Deliberately static
     * because an instance member would become part of the structural type and break consumers that hold
     * a mapped version of the model, such as a Pinia store
     */
    static readonly resetsMissingProperties: boolean = true;

    /**
     * Update this instance from the given data
     * @param jsonElement JSON data to upgrade this instance from
     * @param authoritative Whether and for which fields the given data is a complete snapshot of this instance and
     * everything below it, see {@link Authoritative}
     * @returns Updated instance (may not equal the original instance)
     */
    public update(jsonElement: any, authoritative: Authoritative = false): IModelObject | null {
        if (jsonElement === null) {
            return null;
        }

        if (authoritative && jsonElement instanceof Object && (this.constructor as typeof ModelObject).resetsMissingProperties) {
            for (const key of getNullableProperties(this)) {
                if (!(key in jsonElement) && isReported(this, key, authoritative)) {
                    this[key as keyof this] = null as any;
                }
            }
        }

        for (const [key, value] of Object.entries(jsonElement)) {
            if (key in this) {
                const ownKey = key as keyof this;
                const prop = this[ownKey];

                if (isModelObject(prop)) {
                    // Update model objects
                    const updatedObject = prop.update(value, authoritative);
                    if (prop !== updatedObject) {
                        const propDescriptor = Object.getOwnPropertyDescriptor(this, key);
                        if (propDescriptor !== undefined) {
                            if (propDescriptor.writable || propDescriptor.set !== undefined) {
                                this[ownKey] = updatedObject as any;
                            } else if (process.env.NODE_ENV !== "production") {
                                console.warn(`Model object ${key} changed but it could not be set due to missing setter`);
                            }
                        } else if (process.env.NODE_ENV !== "production") {
                            console.warn(`Model object ${key} changed but it lacks the property descriptor`);
                        }
                    }
                } else if (prop instanceof Array) {
                    if (value instanceof Array) {
                        // Remove deleted items
                        prop.splice(value.length);

                        // Update existing items
                        for (let i = 0; i < Math.min(prop.length, value.length); i++) {
                            const propItem = prop[i];
                            if (propItem === null) {
                                prop[i] = value[i];
                            } else {
                                const newItem = value[i];
                                if (propItem !== newItem) {
                                    prop[i] = newItem;
                                }
                            }
                        }

                        // Add new items
                        for (let i = prop.length; i < value.length; i++) {
                            prop.push(value[i]);
                        }
                    } else if (value === null) {
                        // Arrays may be assignable to null
                        this[ownKey] = value as any;
                    } else if (process.env.NODE_ENV !== "production") {
                        console.warn(`Model array ${key} could not be changed because the target type ${typeof value} is invalid`);
                    }
                } else if (prop instanceof Set) {
                    if (value instanceof Array || value instanceof Set) {
                        // Remove deleted items
                        const newItems = new Set(value);
                        for (let item of new Set(prop)) {
                            if (!newItems.has(item)) {
                                prop.delete(item);
                            }
                        }

                        // Add new items
                        for (let item of value) {
                            if (!prop.has(item)) {
                                prop.add(item);
                            }
                        }
                    } else if (value === null) {
                        // Sets may be assignable to null
                        this[ownKey] = value as any;
                    } else if (process.env.NODE_ENV !== "production") {
                        console.warn(`Model set ${key} could not be changed because the target type ${typeof value} is invalid`);
                    }
                } else if (prop === null || value === null) {
                    // Unfortunately we cannot do type checks during runtime without excessive extra work and possibly
                    // third-party libraries, so skip them for null values until there is a better solution.
                    // FWIW, we would just need "typeof prop" but TS does not seem to be capable of providing this.
                    this[ownKey] = value as any;
                } else {
                    const propType = typeof prop;
                    if (propType === "boolean") {
                        if (typeof value === "boolean") {
                            this[ownKey] = value as any;
                        } else if (typeof value === "number") {
                            // RRF used to report booleans as integers so convert them if necessary
                            this[ownKey] = Boolean(value) as any;
                        } else if (process.env.NODE_ENV !== "production") {
                            console.warn(`Incompatible bool target type ${typeof value} for property ${key}`);
                        }
                    } else if (propType === "number") {
                        if (typeof value === "number" || typeof value === "bigint") {
                            this[ownKey] = value as any;
                        } else if (process.env.NODE_ENV !== "production") {
                            console.warn(`Incompatible number target type ${typeof value} for property ${key}`);
                        }
                    } else if (propType === "bigint") {
                        if (typeof value === "number" || typeof value === "bigint") {
                            this[ownKey] = value as any;
                        } else if (process.env.NODE_ENV !== "production") {
                            console.warn(`Incompatible bigint target type ${typeof value} for property ${key}`);
                        }
                    } else if (propType === "string") {
                        if (typeof value === "string") {
                            this[ownKey] = value as any;
                        } else if (process.env.NODE_ENV !== "production") {
                            console.warn(`Incompatible string target type ${typeof value} for property ${key}`);
                        }
                    } else if (propType === "function") {
                        if (typeof value === "function") {
                            this[ownKey] = value as any;
                        } else if (process.env.NODE_ENV !== "production") {
                            console.warn(`Incompatible function target type ${typeof value} for property ${key}`);
                        }
                    } else if (propType === "object") {
                        if (typeof value === "object") {
                            this[ownKey] = value as any;
                        } else if (process.env.NODE_ENV !== "production") {
                            console.warn(`Incompatible object target type ${typeof value} for property ${key}`);
                        }
                    } else if (process.env.NODE_ENV !== "production") {
                        console.warn(`Incompatible type ${propType} for property ${key} (${typeof value})`);
                    }
                }
            }
        }
        return this;
    }

    /**
     * Wrap a nullable model object property so that type checks can be performed
     * @param key Property key of the derived class
     * @param constructor Constructor for creating new elements
     */
    static wrapModelCollectionProperty<S extends IModelObject, K extends keyof S, T extends IModelObject | null>(self: S, key: K, itemConstructor: { new(): T }): void {
        let propertyValue: any = self[key];
        Object.defineProperty(self, key, {
            get() { return propertyValue; },
            set(newValue) {
                if (newValue === null) {
                    propertyValue = null;
                } else if (propertyValue !== null) {
                    const newModel = propertyValue.update(newValue);
                    if (propertyValue !== newModel) {
                        propertyValue = newModel;
                    }
                } else {
                    const newModel = new ModelCollection(itemConstructor);
                    propertyValue = newModel.update(newValue);
                }
            },
            configurable: true,
            enumerable: true
        });
    }

    /**
     * Wrap a nullable model object property so that type checks can be performed
     * @param key Property key of the derived class
     * @param constructor Constructor for creating new elements
     */
    static wrapModelProperty<S extends IModelObject, K extends keyof S, T extends IModelObject>(self: S, key: K, constructor: { new(): T }): void {
        let propertyValue: any = self[key];
        Object.defineProperty(self, key, {
            get() { return propertyValue; },
            set(newValue) {
                if (newValue === null) {
                    propertyValue = null;
                } else if (propertyValue !== null) {
                    const newModel = propertyValue.update(newValue);
                    if (propertyValue !== newModel) {
                        propertyValue = newModel;
                    }
                } else {
                    const newModel = new constructor();
                    propertyValue = newModel.update(newValue);
                }
            },
            configurable: true,
            enumerable: true
        });
    }
}

export default ModelObject

/**
 * Initialize a model object from the given data
 * @param itemType Model type to create
 * @param data Data to assign
 * @returns Initialized model instance
 */
export function initObject<T>(itemType: { new(): T }, data: { [Property in keyof T]?: T[Property]; }): T {
    return (new itemType() as IModelObject).update(data as any) as T;
}
