module.exports = {
  presets: ['module:@react-native/babel-preset'],
  // O zod 4 usa `export * as`, que o preset do React Native não traduz.
  plugins: ['@babel/plugin-transform-export-namespace-from'],
};
