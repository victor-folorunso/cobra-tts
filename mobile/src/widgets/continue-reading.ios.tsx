import { Gauge, HStack, Image, ProgressView, Spacer, Text, VStack } from '@expo/ui/swift-ui';
import {
  containerBackground,
  font,
  foregroundStyle,
  gaugeStyle,
  lineLimit,
  multilineTextAlignment,
  tint,
  widgetURL,
} from '@expo/ui/swift-ui/modifiers';
import { createWidget, type WidgetEnvironment } from 'expo-widgets';

import type { ReadingProps } from './continue-reading';

/** Runs by itself inside the widget: everything it needs has to be in here. */
const ContinueReading = (props: ReadingProps, environment: WidgetEnvironment) => {
  'widget';
  const [ink, dim, accent] = ['#F4F7F6', '#9AA5A1', '#3DF2B0'];
  const open = widgetURL(props.docId ? `cobratts://continue?doc=${props.docId}` : 'cobratts://');
  const hours = Math.floor(props.minutesLeft / 60);
  const left = hours ? `${hours} h ${props.minutesLeft % 60} min left` : `${props.minutesLeft} min left`;
  const percent = `${Math.round(props.progress * 100)}%`;
  const title = props.docId ? props.title : 'Open something to read';

  if (environment.widgetFamily === 'accessoryCircular') {
    return (
      <Gauge
        value={props.progress}
        currentValueLabel={<Image systemName="book.fill" size={16} />}
        modifiers={[gaugeStyle('circularCapacity'), containerBackground('clear', 'widget'), open]}
      />
    );
  }
  if (environment.widgetFamily === 'accessoryRectangular') {
    return (
      <VStack alignment="leading" spacing={2} modifiers={[containerBackground('clear', 'widget'), open]}>
        <Text modifiers={[font({ weight: 'bold', size: 14 }), lineLimit(1)]}>{title}</Text>
        <ProgressView value={props.progress} />
        <Text modifiers={[font({ size: 12 })]}>{props.docId ? left : 'Cobra'}</Text>
      </VStack>
    );
  }
  return (
    <VStack alignment="leading" spacing={6} modifiers={[containerBackground('#07090D', 'widget'), open]}>
      <HStack>
        <Text modifiers={[font({ weight: 'bold', size: 11 }), foregroundStyle(accent)]}>CONTINUE</Text>
        <Spacer />
        <Image systemName="play.circle.fill" size={26} color={accent} />
      </HStack>
      <Spacer />
      <Text modifiers={[font({ weight: 'bold', size: 16 }), foregroundStyle(ink), lineLimit(3), multilineTextAlignment('leading')]}>{title}</Text>
      <ProgressView value={props.progress} modifiers={[tint(accent)]} />
      <Text modifiers={[font({ size: 12 }), foregroundStyle(dim)]}>{props.docId ? `${percent} · ${left}` : 'Cobra reads it to you'}</Text>
    </VStack>
  );
};

export default createWidget('ContinueReading', ContinueReading, { title: '', docId: '', progress: 0, minutesLeft: 0 });
