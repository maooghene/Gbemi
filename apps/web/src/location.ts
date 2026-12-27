/** The browser's location, or nothing if it is refused or slow. */
export const whereAmI = () =>
  new Promise<{ latitude?: number; longitude?: number }>((done) => {
    if (!navigator.geolocation) return done({});
    navigator.geolocation.getCurrentPosition(
      ({ coords }) => done({ latitude: coords.latitude, longitude: coords.longitude }),
      () => done({}),
      { timeout: 8000 },
    );
  });
