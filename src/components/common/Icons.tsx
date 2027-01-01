import React from 'react';
import { Image, ImageStyle, StyleProp } from 'react-native';
import Svg, { Path, Circle, Rect, Line, Polyline, Polygon, G, Defs, ClipPath } from 'react-native-svg';
import { useTheme } from '../../context/ThemeContext';

interface IconProps {
  size?: number;
  color?: string;
  strokeWidth?: number;
}

interface LogoProps {
  size?: number;
  variant?: 'white' | 'blue';
  style?: StyleProp<ImageStyle>;
}

const LOGO_SOURCES = {
  white: require('../../../assets/brand/logo-mark-white.png'),
  blue: require('../../../assets/brand/logo-mark-blue.png'),
};

const LOGO_ASPECT_RATIO = 527 / 664;

export const Logo: React.FC<LogoProps> = ({ size = 40, variant = 'blue', style }) => (
  <Image
    source={LOGO_SOURCES[variant]}
    style={[{ width: size * LOGO_ASPECT_RATIO, height: size }, style]}
    resizeMode="contain"
    accessibilityLabel="TailorBook logo"
  />
);

// ─── Navigation Icons ─────────────────────────────────────────────────────────

export const HomeIcon = ({ size = 24, color, strokeWidth = 1.8 }: IconProps) => {
  const { colors } = useTheme();
  const c = color ?? colors.textPrimary;
  return (
  <Svg width={size} height={size} viewBox="0 0 24 24" fill="none">
    <Path d="M3 9.5L12 3L21 9.5V20C21 20.5523 20.5523 21 20 21H15V15H9V21H4C3.44772 21 3 20.5523 3 20V9.5Z" stroke={c} strokeWidth={strokeWidth} strokeLinecap="round" strokeLinejoin="round"/>
  </Svg>
  );
};

export const CustomersIcon = ({ size = 24, color, strokeWidth = 1.8 }: IconProps) => {
  const { colors } = useTheme();
  const c = color ?? colors.textPrimary;
  return (
  <Svg width={size} height={size} viewBox="0 0 24 24" fill="none">
    <Circle cx="9" cy="7" r="4" stroke={c} strokeWidth={strokeWidth}/>
    <Path d="M3 21V19C3 16.7909 4.79086 15 7 15H11C13.2091 15 15 16.7909 15 19V21" stroke={c} strokeWidth={strokeWidth} strokeLinecap="round"/>
    <Path d="M16 3.13C17.7699 3.58438 19 5.17441 19 7C19 8.82559 17.7699 10.4156 16 10.87" stroke={c} strokeWidth={strokeWidth} strokeLinecap="round"/>
    <Path d="M21 21V19C20.9936 17.1857 19.7698 15.6022 18 15.13" stroke={c} strokeWidth={strokeWidth} strokeLinecap="round"/>
  </Svg>
  );
};

export const JobsIcon = ({ size = 24, color, strokeWidth = 1.8 }: IconProps) => {
  const { colors } = useTheme();
  const c = color ?? colors.textPrimary;
  return (
  <Svg width={size} height={size} viewBox="0 0 24 24" fill="none">
    <Rect x="3" y="4" width="18" height="17" rx="2" stroke={c} strokeWidth={strokeWidth}/>
    <Path d="M8 4V2" stroke={c} strokeWidth={strokeWidth} strokeLinecap="round"/>
    <Path d="M16 4V2" stroke={c} strokeWidth={strokeWidth} strokeLinecap="round"/>
    <Path d="M3 9H21" stroke={c} strokeWidth={strokeWidth}/>
    <Path d="M8 13H12" stroke={c} strokeWidth={strokeWidth} strokeLinecap="round"/>
    <Path d="M8 17H16" stroke={c} strokeWidth={strokeWidth} strokeLinecap="round"/>
  </Svg>
  );
};

export const MeasurementsIcon = ({ size = 24, color, strokeWidth = 1.8 }: IconProps) => {
  const { colors } = useTheme();
  const c = color ?? colors.textPrimary;
  return (
  <Svg width={size} height={size} viewBox="0 0 24 24" fill="none">
    <Path d="M7 21L17 3" stroke={c} strokeWidth={strokeWidth} strokeLinecap="round"/>
    <Path d="M2 21H22" stroke={c} strokeWidth={strokeWidth} strokeLinecap="round"/>
    <Path d="M10 16.5L12.5 16.5" stroke={c} strokeWidth={strokeWidth} strokeLinecap="round"/>
    <Path d="M8 12.5L13 12.5" stroke={c} strokeWidth={strokeWidth} strokeLinecap="round"/>
    <Path d="M12 8.5L14.5 8.5" stroke={c} strokeWidth={strokeWidth} strokeLinecap="round"/>
  </Svg>
  );
};

export const NotificationsIcon = ({ size = 24, color, strokeWidth = 1.8 }: IconProps) => {
  const { colors } = useTheme();
  const c = color ?? colors.textPrimary;
  return (
  <Svg width={size} height={size} viewBox="0 0 24 24" fill="none">
    <Path d="M18 8C18 6.4087 17.3679 4.88258 16.2426 3.75736C15.1174 2.63214 13.5913 2 12 2C10.4087 2 8.88258 2.63214 7.75736 3.75736C6.63214 4.88258 6 6.4087 6 8C6 15 3 17 3 17H21C21 17 18 15 18 8Z" stroke={c} strokeWidth={strokeWidth} strokeLinecap="round" strokeLinejoin="round"/>
    <Path d="M13.73 21C13.5542 21.3031 13.3018 21.5547 12.9982 21.7295C12.6946 21.9044 12.3504 21.9965 12 21.9965C11.6496 21.9965 11.3054 21.9044 11.0018 21.7295C10.6982 21.5547 10.4458 21.3031 10.27 21" stroke={c} strokeWidth={strokeWidth} strokeLinecap="round" strokeLinejoin="round"/>
  </Svg>
  );
};

export const PaymentsIcon = ({ size = 24, color, strokeWidth = 1.8 }: IconProps) => {
  const { colors } = useTheme();
  const c = color ?? colors.textPrimary;
  return (
  <Svg width={size} height={size} viewBox="0 0 24 24" fill="none">
    <Rect x="2" y="5" width="20" height="14" rx="2" stroke={c} strokeWidth={strokeWidth}/>
    <Path d="M2 10H22" stroke={c} strokeWidth={strokeWidth}/>
    <Path d="M6 15H8" stroke={c} strokeWidth={strokeWidth} strokeLinecap="round"/>
    <Path d="M11 15H13" stroke={c} strokeWidth={strokeWidth} strokeLinecap="round"/>
  </Svg>
  );
};

export const CalendarIcon = ({ size = 24, color, strokeWidth = 1.8 }: IconProps) => {
  const { colors } = useTheme();
  const c = color ?? colors.textPrimary;
  return (
  <Svg width={size} height={size} viewBox="0 0 24 24" fill="none">
    <Rect x="3" y="4" width="18" height="17" rx="2" stroke={c} strokeWidth={strokeWidth}/>
    <Path d="M8 2V6" stroke={c} strokeWidth={strokeWidth} strokeLinecap="round"/>
    <Path d="M16 2V6" stroke={c} strokeWidth={strokeWidth} strokeLinecap="round"/>
    <Path d="M3 9H21" stroke={c} strokeWidth={strokeWidth}/>
    <Circle cx="12" cy="15" r="1.5" fill={c}/>
    <Circle cx="7" cy="15" r="1.5" fill={c}/>
    <Circle cx="17" cy="15" r="1.5" fill={c}/>
  </Svg>
  );
};

export const ReportsIcon = ({ size = 24, color, strokeWidth = 1.8 }: IconProps) => {
  const { colors } = useTheme();
  const c = color ?? colors.textPrimary;
  return (
  <Svg width={size} height={size} viewBox="0 0 24 24" fill="none">
    <Path d="M18 20V10" stroke={c} strokeWidth={strokeWidth} strokeLinecap="round"/>
    <Path d="M12 20V4" stroke={c} strokeWidth={strokeWidth} strokeLinecap="round"/>
    <Path d="M6 20V14" stroke={c} strokeWidth={strokeWidth} strokeLinecap="round"/>
  </Svg>
  );
};

export const SubscriptionIcon = ({ size = 24, color, strokeWidth = 1.8 }: IconProps) => {
  const { colors } = useTheme();
  const c = color ?? colors.textPrimary;
  return (
  <Svg width={size} height={size} viewBox="0 0 24 24" fill="none">
    <Path d="M12 2L15.09 8.26L22 9.27L17 14.14L18.18 21.02L12 17.77L5.82 21.02L7 14.14L2 9.27L8.91 8.26L12 2Z" stroke={c} strokeWidth={strokeWidth} strokeLinecap="round" strokeLinejoin="round"/>
  </Svg>
  );
};

export const SettingsIcon = ({ size = 24, color, strokeWidth = 1.8 }: IconProps) => {
  const { colors } = useTheme();
  const c = color ?? colors.textPrimary;
  return (
  <Svg width={size} height={size} viewBox="0 0 24 24" fill="none">
    <Circle cx="12" cy="12" r="3" stroke={c} strokeWidth={strokeWidth}/>
    <Path d="M19.4 15C19.1 15.8 19.3 16.7 19.9 17.3L20 17.4C20.4 17.8 20.6 18.3 20.6 18.8C20.6 19.3 20.4 19.8 20 20.2C19.6 20.6 19.1 20.8 18.6 20.8C18.1 20.8 17.6 20.6 17.2 20.2L17.1 20.1C16.5 19.5 15.6 19.3 14.8 19.6C14 19.9 13.5 20.6 13.5 21.4V21.6C13.5 22.3 13.2 22.9 12.7 23.3C12.2 23.7 11.5 23.9 10.9 23.7C10.3 23.5 9.8 23.1 9.5 22.5C9.2 21.9 9.2 21.2 9.5 20.6V20.5C9.8 19.7 9.6 18.8 9 18.2C8.4 17.6 7.5 17.4 6.7 17.7H6.6C6 18 5.3 17.9 4.7 17.6C4.1 17.3 3.7 16.8 3.5 16.2C3.3 15.6 3.5 14.9 3.9 14.4L4 14.3C4.6 13.7 4.8 12.8 4.5 12C4.2 11.2 3.5 10.7 2.7 10.7H2.5C1.8 10.7 1.2 10.4 0.8 9.9C0.4 9.4 0.2 8.7 0.4 8.1C0.6 7.5 1 7 1.6 6.7C2.2 6.4 2.9 6.4 3.5 6.7H3.6C4.4 7 5.3 6.8 5.9 6.2C6.5 5.6 6.7 4.7 6.4 3.9V3.8C6.1 3.2 6.2 2.5 6.5 1.9C6.8 1.3 7.3 0.9 7.9 0.7C8.5 0.5 9.2 0.7 9.7 1.1L9.8 1.2C10.4 1.8 11.3 2 12.1 1.7C12.9 1.4 13.4 0.7 13.4 -0.1V-0.3" stroke={c} strokeWidth={strokeWidth} strokeLinecap="round" strokeLinejoin="round"/>
  </Svg>
  );
};

export const HelpIcon = ({ size = 24, color, strokeWidth = 1.8 }: IconProps) => {
  const { colors } = useTheme();
  const c = color ?? colors.textPrimary;
  return (
  <Svg width={size} height={size} viewBox="0 0 24 24" fill="none">
    <Circle cx="12" cy="12" r="10" stroke={c} strokeWidth={strokeWidth}/>
    <Path d="M9.09 9C9.3251 8.33167 9.78915 7.76811 10.4 7.40913C11.0108 7.05016 11.7289 6.91894 12.4272 7.03871C13.1255 7.15849 13.7588 7.52152 14.2151 8.06353C14.6713 8.60553 14.9211 9.29152 14.92 10C14.92 12 11.92 13 11.92 13" stroke={c} strokeWidth={strokeWidth} strokeLinecap="round"/>
    <Circle cx="12" cy="17" r="0.5" fill={c} stroke={c} strokeWidth={strokeWidth}/>
  </Svg>
  );
};

export const LogoutIcon = ({ size = 24, color, strokeWidth = 1.8 }: IconProps) => {
  const { colors } = useTheme();
  const c = color ?? colors.overdue;
  return (
  <Svg width={size} height={size} viewBox="0 0 24 24" fill="none">
    <Path d="M9 21H5C4.46957 21 3.96086 20.7893 3.58579 20.4142C3.21071 20.0391 3 19.5304 3 19V5C3 4.46957 3.21071 3.96086 3.58579 3.58579C3.96086 3.21071 4.46957 3 5 3H9" stroke={c} strokeWidth={strokeWidth} strokeLinecap="round" strokeLinejoin="round"/>
    <Polyline points="16 17 21 12 16 7" stroke={c} strokeWidth={strokeWidth} strokeLinecap="round" strokeLinejoin="round"/>
    <Line x1="21" y1="12" x2="9" y2="12" stroke={c} strokeWidth={strokeWidth} strokeLinecap="round"/>
  </Svg>
  );
};

export const MenuIcon = ({ size = 24, color, strokeWidth = 1.8 }: IconProps) => {
  const { colors } = useTheme();
  const c = color ?? colors.textPrimary;
  return (
  <Svg width={size} height={size} viewBox="0 0 24 24" fill="none">
    <Path d="M3 12H21" stroke={c} strokeWidth={strokeWidth} strokeLinecap="round"/>
    <Path d="M3 6H21" stroke={c} strokeWidth={strokeWidth} strokeLinecap="round"/>
    <Path d="M3 18H15" stroke={c} strokeWidth={strokeWidth} strokeLinecap="round"/>
  </Svg>
  );
};

export const BackIcon = ({ size = 24, color, strokeWidth = 1.8 }: IconProps) => {
  const { colors } = useTheme();
  const c = color ?? colors.textPrimary;
  return (
  <Svg width={size} height={size} viewBox="0 0 24 24" fill="none">
    <Path d="M19 12H5" stroke={c} strokeWidth={strokeWidth} strokeLinecap="round"/>
    <Path d="M12 19L5 12L12 5" stroke={c} strokeWidth={strokeWidth} strokeLinecap="round" strokeLinejoin="round"/>
  </Svg>
  );
};

export const ChevronRightIcon = ({ size = 24, color, strokeWidth = 1.8 }: IconProps) => {
  const { colors } = useTheme();
  const c = color ?? colors.textTertiary;
  return (
  <Svg width={size} height={size} viewBox="0 0 24 24" fill="none">
    <Path d="M9 18L15 12L9 6" stroke={c} strokeWidth={strokeWidth} strokeLinecap="round" strokeLinejoin="round"/>
  </Svg>
  );
};

export const ChevronDownIcon = ({ size = 24, color, strokeWidth = 1.8 }: IconProps) => {
  const { colors } = useTheme();
  const c = color ?? colors.textTertiary;
  return (
  <Svg width={size} height={size} viewBox="0 0 24 24" fill="none">
    <Path d="M6 9L12 15L18 9" stroke={c} strokeWidth={strokeWidth} strokeLinecap="round" strokeLinejoin="round"/>
  </Svg>
  );
};

export const PlusIcon = ({ size = 24, color, strokeWidth = 2 }: IconProps) => {
  const { colors } = useTheme();
  const c = color ?? colors.onPrimary;
  return (
  <Svg width={size} height={size} viewBox="0 0 24 24" fill="none">
    <Path d="M12 5V19" stroke={c} strokeWidth={strokeWidth} strokeLinecap="round"/>
    <Path d="M5 12H19" stroke={c} strokeWidth={strokeWidth} strokeLinecap="round"/>
  </Svg>
  );
};

export const SearchIcon = ({ size = 24, color, strokeWidth = 1.8 }: IconProps) => {
  const { colors } = useTheme();
  const c = color ?? colors.textTertiary;
  return (
  <Svg width={size} height={size} viewBox="0 0 24 24" fill="none">
    <Circle cx="11" cy="11" r="8" stroke={c} strokeWidth={strokeWidth}/>
    <Path d="M21 21L16.65 16.65" stroke={c} strokeWidth={strokeWidth} strokeLinecap="round"/>
  </Svg>
  );
};

export const CloseIcon = ({ size = 24, color, strokeWidth = 1.8 }: IconProps) => {
  const { colors } = useTheme();
  const c = color ?? colors.textSecondary;
  return (
  <Svg width={size} height={size} viewBox="0 0 24 24" fill="none">
    <Path d="M18 6L6 18" stroke={c} strokeWidth={strokeWidth} strokeLinecap="round"/>
    <Path d="M6 6L18 18" stroke={c} strokeWidth={strokeWidth} strokeLinecap="round"/>
  </Svg>
  );
};

export const CheckIcon = ({ size = 24, color, strokeWidth = 2 }: IconProps) => {
  const { colors } = useTheme();
  const c = color ?? colors.ready;
  return (
  <Svg width={size} height={size} viewBox="0 0 24 24" fill="none">
    <Path d="M20 6L9 17L4 12" stroke={c} strokeWidth={strokeWidth} strokeLinecap="round" strokeLinejoin="round"/>
  </Svg>
  );
};

export const EditIcon = ({ size = 24, color, strokeWidth = 1.8 }: IconProps) => {
  const { colors } = useTheme();
  const c = color ?? colors.textPrimary;
  return (
  <Svg width={size} height={size} viewBox="0 0 24 24" fill="none">
    <Path d="M11 4H4C3.46957 4 2.96086 4.21071 2.58579 4.58579C2.21071 4.96086 2 5.46957 2 6V20C2 20.5304 2.21071 21.0391 2.58579 21.4142C2.96086 21.7893 3.46957 22 4 22H18C18.5304 22 19.0391 21.7893 19.4142 21.4142C19.7893 21.0391 20 20.5304 20 20V13" stroke={c} strokeWidth={strokeWidth} strokeLinecap="round" strokeLinejoin="round"/>
    <Path d="M18.5 2.5C18.8978 2.10217 19.4374 1.87868 20 1.87868C20.5626 1.87868 21.1022 2.10217 21.5 2.5C21.8978 2.89782 22.1213 3.43739 22.1213 4C22.1213 4.56261 21.8978 5.10217 21.5 5.5L12 15L8 16L9 12L18.5 2.5Z" stroke={c} strokeWidth={strokeWidth} strokeLinecap="round" strokeLinejoin="round"/>
  </Svg>
  );
};

export const TrashIcon = ({ size = 24, color, strokeWidth = 1.8 }: IconProps) => {
  const { colors } = useTheme();
  const c = color ?? colors.overdue;
  return (
  <Svg width={size} height={size} viewBox="0 0 24 24" fill="none">
    <Path d="M3 6H21" stroke={c} strokeWidth={strokeWidth} strokeLinecap="round"/>
    <Path d="M19 6L18.1245 19.133C18.0544 20.1836 17.1871 21 16.1338 21H7.86624C6.81289 21 5.94563 20.1836 5.87549 19.133L5 6" stroke={c} strokeWidth={strokeWidth} strokeLinecap="round"/>
    <Path d="M8 6V4C8 3.44772 8.44772 3 9 3H15C15.5523 3 16 3.44772 16 4V6" stroke={c} strokeWidth={strokeWidth} strokeLinecap="round"/>
  </Svg>
  );
};

export const CameraIcon = ({ size = 24, color, strokeWidth = 1.8 }: IconProps) => {
  const { colors } = useTheme();
  const c = color ?? colors.textSecondary;
  return (
  <Svg width={size} height={size} viewBox="0 0 24 24" fill="none">
    <Path d="M23 19C23 19.5304 22.7893 20.0391 22.4142 20.4142C22.0391 20.7893 21.5304 21 21 21H3C2.46957 21 1.96086 20.7893 1.58579 20.4142C1.21071 20.0391 1 19.5304 1 19V8C1 7.46957 1.21071 6.96086 1.58579 6.58579C1.96086 6.21071 2.46957 6 3 6H7L9 3H15L17 6H21C21.5304 6 22.0391 6.21071 22.4142 6.58579C22.7893 6.96086 23 7.46957 23 8V19Z" stroke={c} strokeWidth={strokeWidth} strokeLinecap="round" strokeLinejoin="round"/>
    <Circle cx="12" cy="13" r="4" stroke={c} strokeWidth={strokeWidth}/>
  </Svg>
  );
};

export const ClockIcon = ({ size = 24, color, strokeWidth = 1.8 }: IconProps) => {
  const { colors } = useTheme();
  const c = color ?? colors.overdue;
  return (
  <Svg width={size} height={size} viewBox="0 0 24 24" fill="none">
    <Circle cx="12" cy="12" r="10" stroke={c} strokeWidth={strokeWidth}/>
    <Path d="M12 6V12L16 14" stroke={c} strokeWidth={strokeWidth} strokeLinecap="round" strokeLinejoin="round"/>
  </Svg>
  );
};

export const PhoneIcon = ({ size = 24, color, strokeWidth = 1.8 }: IconProps) => {
  const { colors } = useTheme();
  const c = color ?? colors.textSecondary;
  return (
  <Svg width={size} height={size} viewBox="0 0 24 24" fill="none">
    <Path d="M22 16.92V19.92C22.0011 20.4815 21.7669 21.017 21.3518 21.3953C20.9368 21.7736 20.3852 21.9621 19.826 21.917C16.7428 21.5856 13.787 20.5341 11.19 18.85C8.77383 17.3147 6.72534 15.2662 5.19 12.85C3.49998 10.2412 2.44824 7.27099 2.123 4.17C2.078 3.61223 2.26524 3.06281 2.64212 2.64823C3.01901 2.23364 3.55202 1.99934 4.11 2H7.11C8.1165 1.98964 8.97901 2.67988 9.15 3.67C9.32196 4.65025 9.60534 5.60784 10 6.52C10.2721 7.18007 10.1 7.93979 9.57 8.41L8.09 9.89C9.51356 12.3726 11.6274 14.4864 14.11 15.91L15.59 14.43C16.0602 13.9 16.8199 13.7279 17.48 14C18.3922 14.3947 19.3498 14.678 20.33 14.85C21.3398 15.0225 22.0412 15.9012 22 16.92Z" stroke={c} strokeWidth={strokeWidth} strokeLinecap="round" strokeLinejoin="round"/>
  </Svg>
  );
};

export const UserPlusIcon = ({ size = 24, color, strokeWidth = 1.8 }: IconProps) => {
  const { colors } = useTheme();
  const c = color ?? colors.primary;
  return (
  <Svg width={size} height={size} viewBox="0 0 24 24" fill="none">
    <Path d="M16 21V19C16 17.9391 15.5786 16.9217 14.8284 16.1716C14.0783 15.4214 13.0609 15 12 15H5C3.93913 15 2.92172 15.4214 2.17157 16.1716C1.42143 16.9217 1 17.9391 1 19V21" stroke={c} strokeWidth={strokeWidth} strokeLinecap="round" strokeLinejoin="round"/>
    <Circle cx="8.5" cy="7" r="4" stroke={c} strokeWidth={strokeWidth}/>
    <Path d="M20 8V14" stroke={c} strokeWidth={strokeWidth} strokeLinecap="round"/>
    <Path d="M23 11H17" stroke={c} strokeWidth={strokeWidth} strokeLinecap="round"/>
  </Svg>
  );
};

export const BriefcasePlusIcon = ({ size = 24, color, strokeWidth = 1.8 }: IconProps) => {
  const { colors } = useTheme();
  const c = color ?? colors.primary;
  return (
  <Svg width={size} height={size} viewBox="0 0 24 24" fill="none">
    <Rect x="2" y="7" width="20" height="14" rx="2" stroke={c} strokeWidth={strokeWidth}/>
    <Path d="M16 7V5C16 4.46957 15.7893 3.96086 15.4142 3.58579C15.0391 3.21071 14.5304 3 14 3H10C9.46957 3 8.96086 3.21071 8.58579 3.58579C8.21071 3.96086 8 4.46957 8 5V7" stroke={c} strokeWidth={strokeWidth} strokeLinecap="round"/>
    <Path d="M12 12V17" stroke={c} strokeWidth={strokeWidth} strokeLinecap="round"/>
    <Path d="M9.5 14.5H14.5" stroke={c} strokeWidth={strokeWidth} strokeLinecap="round"/>
  </Svg>
  );
};

export const ScissorsIcon = ({ size = 24, color, strokeWidth = 1.8 }: IconProps) => {
  const { colors } = useTheme();
  const c = color ?? colors.textSecondary;
  return (
  <Svg width={size} height={size} viewBox="0 0 24 24" fill="none">
    <Circle cx="6" cy="6" r="3" stroke={c} strokeWidth={strokeWidth}/>
    <Circle cx="6" cy="18" r="3" stroke={c} strokeWidth={strokeWidth}/>
    <Path d="M20 4L8.12 15.88" stroke={c} strokeWidth={strokeWidth} strokeLinecap="round"/>
    <Path d="M14.47 14.48L20 20" stroke={c} strokeWidth={strokeWidth} strokeLinecap="round"/>
    <Path d="M8.12 8.12L12 12" stroke={c} strokeWidth={strokeWidth} strokeLinecap="round"/>
  </Svg>
  );
};

export const AccountIcon = ({ size = 24, color, strokeWidth = 1.8 }: IconProps) => {
  const { colors } = useTheme();
  const c = color ?? colors.textPrimary;
  return (
  <Svg width={size} height={size} viewBox="0 0 24 24" fill="none">
    <Circle cx="12" cy="8" r="4" stroke={c} strokeWidth={strokeWidth}/>
    <Path d="M4 20C4 17.7909 7.58172 16 12 16C16.4183 16 20 17.7909 20 20" stroke={c} strokeWidth={strokeWidth} strokeLinecap="round"/>
  </Svg>
  );
};

export const AlertCircleIcon = ({ size = 24, color, strokeWidth = 1.8 }: IconProps) => {
  const { colors } = useTheme();
  const c = color ?? colors.overdue;
  return (
  <Svg width={size} height={size} viewBox="0 0 24 24" fill="none">
    <Circle cx="12" cy="12" r="10" stroke={c} strokeWidth={strokeWidth}/>
    <Path d="M12 8V12" stroke={c} strokeWidth={strokeWidth} strokeLinecap="round"/>
    <Circle cx="12" cy="16" r="0.5" fill={c} stroke={c} strokeWidth={strokeWidth}/>
  </Svg>
  );
};

export const NotepadIcon = ({ size = 24, color, strokeWidth = 1.8 }: IconProps) => {
  const { colors } = useTheme();
  const c = color ?? colors.primary;
  return (
  <Svg width={size} height={size} viewBox="0 0 24 24" fill="none">
    <Path d="M14 2H6C5.46957 2 4.96086 2.21071 4.58579 2.58579C4.21071 2.96086 4 3.46957 4 4V20C4 20.5304 4.21071 21.0391 4.58579 21.4142C4.96086 21.7893 5.46957 22 6 22H18C18.5304 22 19.0391 21.7893 19.4142 21.4142C19.7893 21.0391 20 20.5304 20 20V8L14 2Z" stroke={c} strokeWidth={strokeWidth} strokeLinecap="round" strokeLinejoin="round"/>
    <Path d="M14 2V8H20" stroke={c} strokeWidth={strokeWidth} strokeLinecap="round" strokeLinejoin="round"/>
    <Path d="M16 13H8" stroke={c} strokeWidth={strokeWidth} strokeLinecap="round"/>
    <Path d="M16 17H8" stroke={c} strokeWidth={strokeWidth} strokeLinecap="round"/>
    <Path d="M10 9H9H8" stroke={c} strokeWidth={strokeWidth} strokeLinecap="round"/>
  </Svg>
  );
};

export const ImageIcon = ({ size = 24, color, strokeWidth = 1.8 }: IconProps) => {
  const { colors } = useTheme();
  const c = color ?? colors.textSecondary;
  return (
  <Svg width={size} height={size} viewBox="0 0 24 24" fill="none">
    <Rect x="3" y="3" width="18" height="18" rx="2" stroke={c} strokeWidth={strokeWidth}/>
    <Circle cx="8.5" cy="8.5" r="1.5" stroke={c} strokeWidth={strokeWidth}/>
    <Path d="M21 15L16 10L5 21" stroke={c} strokeWidth={strokeWidth} strokeLinecap="round" strokeLinejoin="round"/>
  </Svg>
  );
};

export const SparkleIcon = ({ size = 24, color, strokeWidth = 1.8 }: IconProps) => {
  const { colors } = useTheme();
  const c = color ?? colors.primary;
  return (
  <Svg width={size} height={size} viewBox="0 0 24 24" fill="none">
    <Path
      d="M12 3L13.6 9.2C13.9 10.4 14.9 11.3 16 11.6L21 13L16 14.4C14.9 14.7 13.9 15.6 13.6 16.8L12 23L10.4 16.8C10.1 15.6 9.1 14.7 8 14.4L3 13L8 11.6C9.1 11.3 10.1 10.4 10.4 9.2L12 3Z"
      stroke={c}
      strokeWidth={strokeWidth}
      strokeLinecap="round"
      strokeLinejoin="round"
    />
  </Svg>
  );
};

export const TailorIcon = ({ size = 40, color }: IconProps) => {
  const { colors } = useTheme();
  const c = color ?? colors.primary;
  return (
  <Svg width={size} height={size} viewBox="0 0 40 40" fill="none">
    <Circle cx="20" cy="10" r="6" fill={c} opacity="0.15"/>
    <Path d="M14 22C14 22 12 24 12 28H28C28 24 26 22 26 22L22 16H18L14 22Z" fill={c} opacity="0.15"/>
    <Path d="M20 4C22.2 4 24 5.8 24 8C24 10.2 22.2 12 20 12C17.8 12 16 10.2 16 8C16 5.8 17.8 4 20 4Z" stroke={c} strokeWidth="1.5" strokeLinecap="round"/>
    <Path d="M14 22L18 16H22L26 22" stroke={c} strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round"/>
    <Path d="M20 16V12" stroke={c} strokeWidth="1.5" strokeLinecap="round"/>
    <Path d="M12 28H28" stroke={c} strokeWidth="1.5" strokeLinecap="round"/>
    <Path d="M14 22C14 22 12 24 12 28" stroke={c} strokeWidth="1.5" strokeLinecap="round"/>
    <Path d="M26 22C26 22 28 24 28 28" stroke={c} strokeWidth="1.5" strokeLinecap="round"/>
    <Path d="M9 36C11 32 15 30 20 30C25 30 29 32 31 36" stroke={c} strokeWidth="1.5" strokeLinecap="round" opacity="0.4"/>
  </Svg>
  );
};

export const CloudIcon = ({ size = 24, color, strokeWidth = 1.8 }: IconProps) => {
  const { colors } = useTheme();
  const c = color ?? colors.primary;
  return (
  <Svg width={size} height={size} viewBox="0 0 24 24" fill="none">
    <Path d="M18 10H16.74C16.3659 8.38626 15.4577 6.93912 14.1653 5.89865C12.873 4.85818 11.2667 4.28791 9.61 4.28791C7.95332 4.28791 6.34704 4.85818 5.05468 5.89865C3.76232 6.93912 2.85413 8.38626 2.48 10H2C1.46957 10 0.960859 10.2107 0.585786 10.5858C0.210714 10.9609 0 11.4696 0 12V17C0 17.5304 0.210714 18.0391 0.585786 18.4142C0.960859 18.7893 1.46957 19 2 19H18C18.5304 19 19.0391 18.7893 19.4142 18.4142C19.7893 18.0391 20 17.5304 20 17V12C20 11.4696 19.7893 10.9609 19.4142 10.5858C19.0391 10.2107 18.5304 10 18 10Z" stroke={c} strokeWidth={strokeWidth} strokeLinecap="round" strokeLinejoin="round"/>
  </Svg>
  );
};

// ─── Unified SVG icon system ──────────────────────────────────────────────────
// Every icon in the app is a real SVG stroke drawing from this file — no
// emoji, no icon fonts. One stroke weight (1.8), rounded caps/joins, theme
// colours. SvgIcon takes a semantic name; garment icons are drawn silhouettes.

import { View } from 'react-native';

type PathDef = { d: string; fill?: boolean };
const P = (d: string): PathDef => ({ d });
const F = (d: string): PathDef => ({ d, fill: true });

const ICON_PATHS: Record<string, PathDef[]> = {
  'menu-outline': [P('M4 7H20'), P('M4 12H20'), P('M4 17H20')],
  'chevron-forward': [P('M9 18L15 12L9 6')],
  'chevron-back': [P('M15 18L9 12L15 6')],
  'chevron-down': [P('M6 9L12 15L18 9')],
  'chevron-down-outline': [P('M6 9L12 15L18 9')],
  'chevron-up-outline': [P('M6 15L12 9L18 15')],
  'chevron-forward-outline': [P('M9 18L15 12L9 6')],
  'add-outline': [P('M12 5V19'), P('M5 12H19')],
  'receipt-outline': [P('M6 3H18V21L15 19L12 21L9 19L6 21Z'), P('M9 8H15'), P('M9 12H15')],
  'pricetag-outline': [P('M3 12V4A1 1 0 0 1 4 3H12L21 12L12 21Z'), P('M7.5 7.5H7.6')],
  'briefcase-outline': [P('M4 8H20A1 1 0 0 1 21 9V19A1 1 0 0 1 20 20H4A1 1 0 0 1 3 19V9A1 1 0 0 1 4 8Z'), P('M9 8V6A3 3 0 0 1 15 6V8'), P('M3 13H21')],
  checkmark: [P('M20 6L9 17L4 12')],
  'checkmark-done': [P('M18 6L8.5 15.5L5 12'), P('M22 6L12.5 15.5L11 14')],
  'checkmark-done-outline': [P('M18 6L8.5 15.5L5 12'), P('M22 6L12.5 15.5L11 14')],
  'checkmark-circle': [P('M21 12A9 9 0 1 1 12 3A9 9 0 0 1 21 12Z'), P('M8.5 12.5L11 15L15.5 9.5')],
  'checkmark-circle-outline': [P('M21 12A9 9 0 1 1 12 3A9 9 0 0 1 21 12Z'), P('M8.5 12.5L11 15L15.5 9.5')],
  close: [P('M18 6L6 18'), P('M6 6L18 18')],
  'close-circle': [P('M21 12A9 9 0 1 1 12 3A9 9 0 0 1 21 12Z'), P('M15 9L9 15'), P('M9 9L15 15')],
  camera: [P('M4 7H7L9.5 4H14.5L17 7H20A1 1 0 0 1 21 8V19A1 1 0 0 1 20 20H4A1 1 0 0 1 3 19V8A1 1 0 0 1 4 7Z'), P('M15.5 13.5A3.5 3.5 0 1 1 8.5 13.5A3.5 3.5 0 0 1 15.5 13.5Z')],
  'image-outline': [P('M4 4H20A1 1 0 0 1 21 5V19A1 1 0 0 1 20 20H4A1 1 0 0 1 3 19V5A1 1 0 0 1 4 4Z'), P('M10 10A1.6 1.6 0 1 1 6.8 10A1.6 1.6 0 0 1 10 10Z'), P('M21 15L16 10L5 21')],
  'notifications-outline': [P('M18 8A6 6 0 1 0 6 8C6 15 3 17 3 17H21C21 17 18 15 18 8Z'), P('M10.3 21A2 2 0 0 0 13.7 21')],
  'calendar-outline': [P('M5 5H19A2 2 0 0 1 21 7V19A2 2 0 0 1 19 21H5A2 2 0 0 1 3 19V7A2 2 0 0 1 5 5Z'), P('M3 10H21'), P('M8 3V7'), P('M16 3V7')],
  'person-outline': [P('M16 11A4 4 0 1 1 8 11A4 4 0 0 1 16 11Z'), P('M4 21C4 17.7 7.6 15.5 12 15.5C16.4 15.5 20 17.7 20 21')],
  'person-circle-outline': [P('M21 12A9 9 0 1 1 3 12A9 9 0 0 1 21 12Z'), P('M15 10A3 3 0 1 1 9 10A3 3 0 0 1 15 10Z'), P('M5.5 19C6.8 16.8 9.2 15.8 12 15.8C14.8 15.8 17.2 16.8 18.5 19')],
  'person-add-outline': [P('M14 11A4 4 0 1 1 6 11A4 4 0 0 1 14 11Z'), P('M2 21C2 17.7 5.1 15.5 9 15.5C11 15.5 12.8 16 14.2 17'), P('M19 8V14'), P('M16 11H22')],
  'people-outline': [P('M13 10A3.5 3.5 0 1 1 6 10A3.5 3.5 0 0 1 13 10Z'), P('M2.5 20C2.5 16.9 5.4 15 9 15C12.6 15 15.5 16.9 15.5 20'), P('M16 6.7A3.5 3.5 0 0 1 16 13.3'), P('M18.5 15.4C20.3 16.2 21.5 17.8 21.5 20')],
  'mail-outline': [P('M4 5H20A1 1 0 0 1 21 6V18A1 1 0 0 1 20 19H4A1 1 0 0 1 3 18V6A1 1 0 0 1 4 5Z'), P('M3.5 6.5L12 13L20.5 6.5')],
  'lock-closed-outline': [P('M6 11H18A1 1 0 0 1 19 12V20A1 1 0 0 1 18 21H6A1 1 0 0 1 5 20V12A1 1 0 0 1 6 11Z'), P('M8 11V7A4 4 0 0 1 16 7V11')],
  'lock-open-outline': [P('M6 11H18A1 1 0 0 1 19 12V20A1 1 0 0 1 18 21H6A1 1 0 0 1 5 20V12A1 1 0 0 1 6 11Z'), P('M8 11V7A4 4 0 0 1 15.8 5.6')],
  'cloud-outline': [P('M7 18.5H17.5A4.25 4.25 0 0 0 18 10.1 6 6 0 0 0 6.4 8.6 4.75 4.75 0 0 0 7 18.5Z')],
  'cloud-done-outline': [P('M7 18.5H17.5A4.25 4.25 0 0 0 18 10.1 6 6 0 0 0 6.4 8.6 4.75 4.75 0 0 0 7 18.5Z'), P('M9.5 14.5L11.3 16.3L15 12.6')],
  'eye-outline': [P('M2.5 12C4.5 7.5 8 5 12 5C16 5 19.5 7.5 21.5 12C19.5 16.5 16 19 12 19C8 19 4.5 16.5 2.5 12Z'), P('M15 12A3 3 0 1 1 9 12A3 3 0 0 1 15 12Z')],
  'eye-off-outline': [P('M4 4L20 20'), P('M10.6 6.1C11.1 6 11.5 6 12 6C16 6 19.5 8.5 21.5 12C20.6 14 19.4 15.6 18 16.7'), P('M6.6 6.9C4.9 8.2 3.5 9.9 2.5 12C4.5 16.5 8 19 12 19C13.1 19 14.2 18.8 15.2 18.4')],
  'wallet-outline': [P('M3 7A2 2 0 0 1 5 5H19A2 2 0 0 1 21 7V17A2 2 0 0 1 19 19H5A2 2 0 0 1 3 17Z'), P('M16.5 12H21V16H16.5A2 2 0 0 1 14.5 14A2 2 0 0 1 16.5 12Z')],
  'trash-outline': [P('M4 7H20'), P('M9 7V4H15V7'), P('M6 7L7 20H17L18 7'), P('M10 11V16'), P('M14 11V16')],
  'storefront-outline': [P('M4 10V20H20V10'), P('M3 6L5 3H19L21 6C21 8 19.5 9.5 17.8 9.5C16.4 9.5 15.2 8.7 14.7 7.5C14.2 8.7 13 9.5 11.6 9.5C10.2 9.5 9 8.7 8.5 7.5C8 8.7 6.8 9.5 5.4 9.5C3.9 9.5 3 8 3 6Z'), P('M9 20V14H15V20')],
  'cube-outline': [P('M12 3L20 7.5V16.5L12 21L4 16.5V7.5Z'), P('M4 7.5L12 12L20 7.5'), P('M12 12V21')],
  'bag-check-outline': [P('M5 8H19L18 20H6Z'), P('M9 8V6A3 3 0 0 1 15 6V8'), P('M9.5 14L11.5 16L15 12.5')],
  'document-text-outline': [P('M7 3H14L19 8V20A1 1 0 0 1 18 21H7A1 1 0 0 1 6 20V4A1 1 0 0 1 7 3Z'), P('M14 3V8H19'), P('M9 13H15'), P('M9 17H15')],
  'location-outline': [P('M12 21C12 21 5 15.5 5 10A7 7 0 0 1 19 10C19 15.5 12 21 12 21Z'), P('M14.5 10A2.5 2.5 0 1 1 9.5 10A2.5 2.5 0 0 1 14.5 10Z')],
  'hand-left-outline': [P('M8 12V5.5A1.5 1.5 0 0 1 11 5.5V11'), P('M11 11V4.5A1.5 1.5 0 0 1 14 4.5V11'), P('M14 11V5.5A1.5 1.5 0 0 1 17 5.5V13'), P('M8 12L6.2 10.2A1.6 1.6 0 0 0 4 12.4C4.8 17.5 7.8 21 12 21C15.9 21 18.5 18.2 18.5 14V13')],
  'cut-outline': [P('M9 9A3 3 0 1 1 3 9A3 3 0 0 1 9 9Z'), P('M9 15A3 3 0 1 1 3 15A3 3 0 0 1 9 15Z'), P('M20 4L8.1 15.9'), P('M14.5 14.5L20 20'), P('M8.1 8.1L12 12')],
  'cloud-offline-outline': [P('M4 4L20 20'), P('M7 18H17A4.5 4.5 0 0 0 17.5 9.1'), P('M6.7 10.7A5 5 0 0 1 15.8 7.6')],
  'add-circle-outline': [P('M21 12A9 9 0 1 1 3 12A9 9 0 0 1 21 12Z'), P('M12 8V16'), P('M8 12H16')],
  'refresh-outline': [P('M20 12A8 8 0 1 1 17.7 6.3'), P('M20 3V8H15')],
  sparkles: [P('M12 4L13.4 9.6L19 11L13.4 12.4L12 18L10.6 12.4L5 11L10.6 9.6Z'), P('M18.5 15.5L19.2 18L21.7 18.7L19.2 19.4L18.5 22L17.8 19.4L15.3 18.7L17.8 18Z')],
  'sparkles-outline': [P('M12 4L13.4 9.6L19 11L13.4 12.4L12 18L10.6 12.4L5 11L10.6 9.6Z'), P('M18.5 15.5L19.2 18L21.7 18.7L19.2 19.4L18.5 22L17.8 19.4L15.3 18.7L17.8 18Z')],
  star: [F('M12 3.5L14.7 9.3L21 10.1L16.4 14.5L17.6 20.8L12 17.7L6.4 20.8L7.6 14.5L3 10.1L9.3 9.3Z')],
  'star-outline': [P('M12 3.5L14.7 9.3L21 10.1L16.4 14.5L17.6 20.8L12 17.7L6.4 20.8L7.6 14.5L3 10.1L9.3 9.3Z')],
  'sunny-outline': [P('M16 12A4 4 0 1 1 8 12A4 4 0 0 1 16 12Z'), P('M12 2.5V5'), P('M12 19V21.5'), P('M2.5 12H5'), P('M19 12H21.5'), P('M5.3 5.3L7 7'), P('M17 17L18.7 18.7'), P('M18.7 5.3L17 7'), P('M7 17L5.3 18.7')],
  'moon-outline': [P('M20 14.5A8.5 8.5 0 1 1 9.5 4A7 7 0 0 0 20 14.5Z')],
  'phone-portrait-outline': [P('M8 3H16A1 1 0 0 1 17 4V20A1 1 0 0 1 16 21H8A1 1 0 0 1 7 20V4A1 1 0 0 1 8 3Z'), P('M11 18H13')],
  'shirt-outline': [P('M8 4L4 7L6 11L8 10V20H16V10L18 11L20 7L16 4C15.5 6 13.9 7 12 7C10.1 7 8.5 6 8 4Z')],
  'color-palette-outline': [P('M12 4A8 8 0 1 0 12 20C13.5 20 14 19 13.6 17.8C13.2 16.7 14 15.5 15.3 15.5H16A4.5 4.5 0 0 0 20.5 11C20.5 7.1 16.7 4 12 4Z'), F('M7.5 10.5A1.2 1.2 0 1 1 5.1 10.5A1.2 1.2 0 0 1 7.5 10.5Z'), F('M11.5 7.5A1.2 1.2 0 1 1 9.1 7.5A1.2 1.2 0 0 1 11.5 7.5Z'), F('M16.5 9.5A1.2 1.2 0 1 1 14.1 9.5A1.2 1.2 0 0 1 16.5 9.5Z')],
  'shield-outline': [P('M12 3L5 5.5V11C5 16 8 19.5 12 21C16 19.5 19 16 19 11V5.5Z')],
  'shield-checkmark-outline': [P('M12 3L5 5.5V11C5 16 8 19.5 12 21C16 19.5 19 16 19 11V5.5Z'), P('M9 11.5L11.2 13.7L15 9.8')],
  'warning-outline': [P('M12 4L21 20H3Z'), P('M12 10V14'), F('M12.8 16.8A0.9 0.9 0 1 1 11 16.8A0.9 0.9 0 0 1 12.8 16.8Z')],
  'help-circle-outline': [P('M21 12A9 9 0 1 1 3 12A9 9 0 0 1 21 12Z'), P('M9.5 9.5A2.5 2.5 0 1 1 12 12V13.5'), F('M12.8 16.8A0.9 0.9 0 1 1 11 16.8A0.9 0.9 0 0 1 12.8 16.8Z')],
  'information-circle': [P('M21 12A9 9 0 1 1 3 12A9 9 0 0 1 21 12Z'), P('M12 11V16'), F('M12.8 8A0.9 0.9 0 1 1 11 8A0.9 0.9 0 0 1 12.8 8Z')],
  'information-circle-outline': [P('M21 12A9 9 0 1 1 3 12A9 9 0 0 1 21 12Z'), P('M12 11V16'), F('M12.8 8A0.9 0.9 0 1 1 11 8A0.9 0.9 0 0 1 12.8 8Z')],
  'alert-circle': [P('M21 12A9 9 0 1 1 3 12A9 9 0 0 1 21 12Z'), P('M12 8V13'), F('M12.8 16A0.9 0.9 0 1 1 11 16A0.9 0.9 0 0 1 12.8 16Z')],
  'git-commit-outline': [P('M4 12H9'), P('M15 12H20'), P('M15 12A3 3 0 1 1 9 12A3 3 0 0 1 15 12Z')],
  'layers-outline': [P('M12 4L21 9L12 14L3 9Z'), P('M3.5 13.5L12 18L20.5 13.5'), P('M3.5 17.5L12 22L20.5 17.5')],
  // Chat bubble + phone — WhatsApp-style contact action, drawn, not a brand asset
  'logo-whatsapp': [P('M20.5 12A8.5 8.5 0 0 1 8.2 19.2L4 20.5L5.3 16.5A8.5 8.5 0 1 1 20.5 12Z'), P('M9.5 8.5C9.5 12 11.5 14.5 15 15.5L16 14L13.8 12.8L12.8 13.8C11.6 13 10.7 12 10.1 10.8L11 9.8L9.9 7.6Z')],
  'thumbs-up-outline': [P('M7 11V20H4V11Z'), P('M7 11L11.5 4.5C13 4.5 13.8 5.7 13.4 7.2L12.8 9.5H19A1.5 1.5 0 0 1 20.4 11.3L19 18.5A2 2 0 0 1 17 20H7')],
  'thumbs-down-outline': [P('M7 13V4H4V13Z'), P('M7 13L11.5 19.5C13 19.5 13.8 18.3 13.4 16.8L12.8 14.5H19A1.5 1.5 0 0 0 20.4 12.7L19 5.5A2 2 0 0 0 17 4H7')],
  'paper-plane-outline': [P('M21 3L10.8 13.2'), P('M21 3L14.2 21L10.8 13.2L3 9.8Z')],
  'share-outline': [P('M12 15V4'), P('M8 7.5L12 3.5L16 7.5'), P('M5 12V19A1.5 1.5 0 0 0 6.5 20.5H17.5A1.5 1.5 0 0 0 19 19V12')],
  'download-outline': [P('M12 4V15'), P('M7.5 11L12 15.5L16.5 11'), P('M4.5 19.5H19.5')],
  'heart-outline': [P('M12 20.5C7 16.5 3.5 13.3 3.5 9.6C3.5 6.9 5.6 5 8 5C9.7 5 11.2 5.9 12 7.2C12.8 5.9 14.3 5 16 5C18.4 5 20.5 6.9 20.5 9.6C20.5 13.3 17 16.5 12 20.5Z')],
  'time-outline': [P('M21 12A9 9 0 1 1 3 12A9 9 0 0 1 21 12Z'), P('M12 7V12L15.5 14')],
  'sunrise-outline': [P('M5 18A7 7 0 0 1 19 18'), P('M12 5V2.5'), P('M5.6 8.6L3.8 6.8'), P('M18.4 8.6L20.2 6.8'), P('M3 21H21')],
  'sunset-outline': [P('M5 18A7 7 0 0 1 19 18'), P('M12 2.5V6'), P('M9.5 4L12 6.5L14.5 4'), P('M3 21H21')],
  'trending-up-outline': [P('M3.5 17L9 11.5L13 14.5L20 7.5'), P('M15 7H20.5V12.5')],
  'search-outline': [P('M15.5 15.5A6.5 6.5 0 1 1 2.5 8.5A6.5 6.5 0 0 1 15.5 8.5Z'), P('M20.5 20.5L16 16')],
  'create-outline': [P('M16.5 4.5L19.5 7.5L9 18H6V15Z'), P('M14.5 6.5L17.5 9.5')],
  'link-outline': [P('M10 14A4.5 4.5 0 0 0 16.4 14L19 11.4A4.5 4.5 0 1 0 12.6 5L11 6.6'), P('M14 10A4.5 4.5 0 0 0 7.6 10L5 12.6A4.5 4.5 0 1 0 11.4 19L13 17.4')],
  'list-outline': [P('M9 6H20'), P('M9 12H20'), P('M9 18H20'), F('M5 6.8A1.1 1.1 0 1 1 2.8 6.8A1.1 1.1 0 0 1 5 6.8Z'), F('M5 12.8A1.1 1.1 0 1 1 2.8 12.8A1.1 1.1 0 0 1 5 12.8Z'), F('M5 18.8A1.1 1.1 0 1 1 2.8 18.8A1.1 1.1 0 0 1 5 18.8Z')],
  'ellipsis-horizontal': [F('M6 12.8A1.4 1.4 0 1 1 3.2 12.8A1.4 1.4 0 0 1 6 12.8Z'), F('M13.4 12.8A1.4 1.4 0 1 1 10.6 12.8A1.4 1.4 0 0 1 13.4 12.8Z'), F('M20.8 12.8A1.4 1.4 0 1 1 18 12.8A1.4 1.4 0 0 1 20.8 12.8Z')],
  'copy-outline': [P('M9 9H19A1 1 0 0 1 20 10V19A1 1 0 0 1 19 20H9A1 1 0 0 1 8 19V10A1 1 0 0 1 9 9Z'), P('M5 15H4A1 1 0 0 1 3 14V5A1 1 0 0 1 4 4H13A1 1 0 0 1 14 5V6')],
  'arrow-undo-outline': [P('M8 6L4 10L8 14'), P('M4 10H14A6 6 0 0 1 14 22H10')],
  'arrow-redo-outline': [P('M16 6L20 10L16 14'), P('M20 10H10A6 6 0 0 0 10 22H14')],
  'align-left': [P('M4 6H20'), P('M4 10.5H14'), P('M4 15H20'), P('M4 19.5H14')],
  'align-center': [P('M4 6H20'), P('M7 10.5H17'), P('M4 15H20'), P('M7 19.5H17')],
  'align-right': [P('M4 6H20'), P('M10 10.5H20'), P('M4 15H20'), P('M10 19.5H20')],
  'ellipsis-vertical': [F('M12.8 5.6A1.4 1.4 0 1 1 10 5.6A1.4 1.4 0 0 1 12.8 5.6Z'), F('M12.8 12.8A1.4 1.4 0 1 1 10 12.8A1.4 1.4 0 0 1 12.8 12.8Z'), F('M12.8 20A1.4 1.4 0 1 1 10 20A1.4 1.4 0 0 1 12.8 20Z')],
  'archive-outline': [P('M4 4H20V8H4Z'), P('M5 8V19A1 1 0 0 0 6 20H18A1 1 0 0 0 19 19V8'), P('M9.5 12H14.5')],
  'pin-outline': [P('M9 4H15L14 10L18 14H6L10 10Z'), P('M12 14V21')],
  'filter-outline': [P('M4 5H20L14 12.5V19L10 21V12.5Z')],
  'swap-vertical-outline': [P('M8 4V20'), P('M4.5 7.5L8 4L11.5 7.5'), P('M16 20V4'), P('M12.5 16.5L16 20L19.5 16.5')],
  'call-outline': [P('M6 3.5H9.5L11 8L8.8 9.8C10 12 12 14 14.2 15.2L16 13L20.5 14.5V18A2 2 0 0 1 18.4 20C11.5 19.4 4.6 12.5 4 5.6A2 2 0 0 1 6 3.5Z')],
  'print-outline': [P('M7 8V3.5H17V8'), P('M5 8H19A2 2 0 0 1 21 10V16H17'), P('M3 10A2 2 0 0 1 5 8'), P('M3 16H7'), P('M7 13H17V20.5H7Z'), P('M9.5 16.5H14.5')],
  'cash-outline': [P('M3 7H21V17H3Z'), P('M15.5 12A3.5 3.5 0 1 1 8.5 12A3.5 3.5 0 0 1 15.5 12Z')],
  'ruler-outline': [P('M3 17L17 3L21 7L7 21Z'), P('M8 16L10 18'), P('M11 13L13 15'), P('M14 10L16 12')],
  'chat-outline': [P('M4 5H20A1 1 0 0 1 21 6V16A1 1 0 0 1 20 17H9L4 21Z')],
  'folder-outline': [P('M3 7A2 2 0 0 1 5 5H10L12 7.5H19A2 2 0 0 1 21 9.5V18A2 2 0 0 1 19 20H5A2 2 0 0 1 3 18Z')],
  'trending-down-outline': [P('M3.5 7L9 12.5L13 9.5L20 16.5'), P('M15 17H20.5V11.5')],
};

export type SvgIconName = keyof typeof ICON_PATHS;

export const SvgIcon = ({ name, size = 24, color, strokeWidth = 1.8, style }: IconProps & { name: string; style?: any }) => {
  const { colors } = useTheme();
  const c = color ?? colors.textPrimary;
  const paths = ICON_PATHS[name] ?? ICON_PATHS['information-circle-outline'];
  const svg = (
    <Svg width={size} height={size} viewBox="0 0 24 24" fill="none">
      {paths.map((p, i) => (
        <Path key={i} d={p.d} stroke={c} strokeWidth={strokeWidth} strokeLinecap="round" strokeLinejoin="round" fill={p.fill ? c : 'none'} />
      ))}
    </Svg>
  );
  return style ? <View style={style}>{svg}</View> : svg;
};

// ─── Garment silhouettes (outfit types) ───────────────────────────────────────
const GARMENT_PATHS: Record<string, PathDef[]> = {
  Agbada: [P('M9 3.5C10 5 11 5.6 12 5.6C13 5.6 14 5 15 3.5L19.5 7L21 16.5L17.5 15.5V20.5H6.5V15.5L3 16.5L4.5 7Z'), P('M12 5.6V12'), P('M9.5 8.5H14.5')],
  Senator: [P('M9.5 3.5H14.5L17 6V20.5H7V6Z'), P('M12 3.5V14'), P('M7 16.5H17')],
  Suit: [P('M8.5 3.5L12 8L15.5 3.5L18 5.5V20.5H6V5.5Z'), P('M12 8V20.5'), P('M8.5 3.5L10 10'), P('M15.5 3.5L14 10')],
  Shirt: [P('M8.5 4L4.5 7L6.3 11L8.3 10V20H15.7V10L17.7 11L19.5 7L15.5 4C15 6 13.7 7 12 7C10.3 7 9 6 8.5 4Z'), P('M12 7V20')],
  Trouser: [P('M7 3.5H17L18 20.5H14L12 10.5L10 20.5H6Z'), P('M7 7H17')],
  Gown: [P('M9.5 3.5C10.2 5 11 5.6 12 5.6C13 5.6 13.8 5 14.5 3.5L15.5 9L19 20.5H5L8.5 9Z'), P('M8.5 9H15.5')],
  Kaftan: [P('M9.5 3.5C10.3 5 11.1 5.6 12 5.6C12.9 5.6 13.7 5 14.5 3.5L18 6L19 11L16.5 10V20.5H7.5V10L5 11L6 6Z'), P('M12 5.6V11')],
  Skirt: [P('M8 4H16L19.5 20H4.5Z'), P('M8 7.5H16'), P('M10 7.5L9 20'), P('M14 7.5L15 20')],
  Blouse: [P('M9 4L5 6.5L6.5 10.5L8.5 9.5V19H15.5V9.5L17.5 10.5L19 6.5L15 4C14.5 6.2 13.4 7.2 12 7.2C10.6 7.2 9.5 6.2 9 4Z'), P('M8.5 15.5H15.5')],
  Other: [P('M20 4L8.1 15.9'), P('M9 9A3 3 0 1 1 3 9A3 3 0 0 1 9 9Z'), P('M9 15A3 3 0 1 1 3 15A3 3 0 0 1 9 15Z'), P('M14.5 14.5L20 20')],
};

export const OutfitIcon = ({ outfitType, size = 24, color, strokeWidth = 1.8 }: IconProps & { outfitType?: string | null }) => {
  const { colors } = useTheme();
  const c = color ?? colors.primary;
  const paths = GARMENT_PATHS[outfitType ?? 'Other'] ?? GARMENT_PATHS.Other;
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" fill="none">
      {paths.map((p, i) => (
        <Path key={i} d={p.d} stroke={c} strokeWidth={strokeWidth} strokeLinecap="round" strokeLinejoin="round" fill="none" />
      ))}
    </Svg>
  );
};
