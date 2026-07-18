module.exports = {
  apps: [
    {
      name: "seedance-prompt-tool",
      script: "node_modules/.bin/next",
      args: "start",
      env: {
        NODE_ENV: "production",
        PORT: 3000,
      },
    },
  ],
};
