describe('wb-rules composite types', () => {

  it('Should expand type "text"', () => {

    const controlOptions: WbRules.ControlOptions = {
      type: 'text',

    };

    expectTypeOf(controlOptions.enum)
      .toEqualTypeOf<Record<string, WbRules.Title> | undefined>();

  });

  it('Should expand dedicated type "text"', () => {

    const controlOptions: WbRules.TextControlOptions = {
      type: 'text',

    };

    expectTypeOf(controlOptions.enum)
      .toEqualTypeOf<Record<string, WbRules.Title> | undefined>();

  });

  it('Should expand type "value"', () => {

    const controlOptions: WbRules.ControlOptions = {
      type: 'value',
    };

    expectTypeOf(controlOptions.enum)
      .toEqualTypeOf<Record<number, WbRules.Title> | undefined>();

    expectTypeOf(controlOptions.min)
      .toEqualTypeOf<number | undefined>();

    expectTypeOf(controlOptions.max)
      .toEqualTypeOf<number | undefined>();

  });

  it('Should expand dedicated type "value"', () => {

    const controlOptions: WbRules.ValueControlOptions = {
      type: 'value',
    };

    expectTypeOf(controlOptions.enum)
      .toEqualTypeOf<Record<number, WbRules.Title> | undefined>();

    expectTypeOf(controlOptions.min)
      .toEqualTypeOf<number | undefined>();

    expectTypeOf(controlOptions.max)
      .toEqualTypeOf<number | undefined>();

  });

  it('Should expand type "range"', () => {

    const controlOptions: WbRules.ControlOptions = {
      type: 'range',
    };

    expectTypeOf(controlOptions.min)
      .toEqualTypeOf<number | undefined>();

    expectTypeOf(controlOptions.max)
      .toEqualTypeOf<number | undefined>();

  });

  it('Should expand dedicated type "range"', () => {

    const controlOptions: WbRules.RangeControlOptions = {
      type: 'range',
    };

    expectTypeOf(controlOptions.min)
      .toEqualTypeOf<number | undefined>();

    expectTypeOf(controlOptions.max)
      .toEqualTypeOf<number | undefined>();

  });

});

describe('wb-rules runtime types', () => {

  it('Should allow null and undefined in dev and RuleOptions.then', () => {

    expectTypeOf(dev['device/control'])
      .toEqualTypeOf<WbRules.DevValue>();

    expectTypeOf(dev['device'])
      .toEqualTypeOf<WbRules.DevValue | Record<string, WbRules.DevValue>>();

    const controlRecord = dev['device'] as Record<string, WbRules.DevValue>;

    expectTypeOf(controlRecord['control'])
      .toEqualTypeOf<WbRules.MqttValue | null | undefined>();

    const rule: WbRules.RuleOptions = {
      whenChanged: 'device/control',
      then(newValue) {

        expectTypeOf(newValue)
          .toEqualTypeOf<WbRules.MqttValue | null | undefined>();

      },
    };

    expectTypeOf(rule).toExtend<WbRules.RuleOptions>();

  });

  it('Should type module.static and numeric Duktape timers', () => {

    expectTypeOf(module.static)
      .toEqualTypeOf<WbRules.ModuleStatic>();

    const noop = (): void => undefined;

    expectTypeOf(setTimeout)
      .toBeCallableWith(noop, 100);

    expectTypeOf(setInterval)
      .toBeCallableWith(noop, 100);

    expectTypeOf(clearTimeout)
      .toBeCallableWith(123);

    expectTypeOf(clearInterval)
      .toBeCallableWith(123);

  });

  it('Should require MqttValue in publish', () => {

    expectTypeOf(publish)
      .parameters.toEqualTypeOf<[string, WbRules.MqttValue, number?, boolean?]>();

  });

});
