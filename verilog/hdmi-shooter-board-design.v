`timescale 1ns/1ps
// Tang Nano 9K arcade board with HDMI output, 1280x720 at 60 Hz.
//
// 주의: 이 코드를 실제 Sipeed 보드에 올려도 게임은 실행되지 않습니다.
//   게임은 Elepang에 내장된 에뮬레이터가 실행합니다 ("HDMI 가상 화면 열기").
//   아래 z80_cpu와 arcade_video는 자리만 있는 모듈입니다.
//
// NOTE: this code does NOT run the game on a real Sipeed board.
//   The game runs in Elepang's built-in emulator, in the virtual display.
//   z80_cpu and arcade_video below are placeholders, not working cores.
//   The HDMI part for the real chip (GOWIN) has not been tested on hardware.
module top (
  input  wire       clk,         // 27 MHz
  input  wire       coin_n,      // S1
  input  wire       start_n,     // S2
  input  wire [4:0] joy_n,       // fire, down, right, left, up; 0 = pressed
  output wire [5:0] led_n,
  output wire       tmds_clk_p, tmds_clk_n,
  output wire [2:0] tmds_d_p,   tmds_d_n
);
  wire pixel_clk, serial_clk;
  video_clock u_clock (.clk(clk), .pixel_clk(pixel_clk), .serial_clk(serial_clk));

  wire [10:0] x;
  wire [9:0]  y;
  wire hsync, vsync, active;
  hdmi_timing u_timing (.clk(pixel_clk), .x(x), .y(y), .hsync(hsync), .vsync(vsync), .active(active));

  // The 224x288 game picture, doubled, in the middle of 1280x720.
  wire in_picture = active && x >= 416 && x < 864 && y >= 72 && y < 648;
  wire [10:0] left = x - 11'd416;
  wire [9:0]  down = y - 10'd72;
  wire [7:0]  color;             // BBGGGRRR, as in the board's colour PROM
  shooter_board u_board (
    .clk(pixel_clk), .frame(vsync), .px(left[8:1]), .py(down[9:1]),
    .left_n(joy_n[1]), .right_n(joy_n[2]), .fire_n(joy_n[4]), .coin_n(coin_n), .start_n(start_n),
    .color(color)
  );
  wire [7:0] red   = in_picture ? {color[2:0], color[2:0], color[2:1]} : 8'd0;
  wire [7:0] green = in_picture ? {color[5:3], color[5:3], color[5:4]} : 8'd0;
  wire [7:0] blue  = in_picture ? {4{color[7:6]}} : 8'd0;

  wire [9:0] code_b, code_g, code_r;
  tmds_encoder u_blue  (.clk(pixel_clk), .active(active), .control({vsync, hsync}), .data(blue),  .code(code_b));
  tmds_encoder u_green (.clk(pixel_clk), .active(active), .control(2'b00),          .data(green), .code(code_g));
  tmds_encoder u_red   (.clk(pixel_clk), .active(active), .control(2'b00),          .data(red),   .code(code_r));

  tmds_output u_out0 (.pixel_clk(pixel_clk), .serial_clk(serial_clk), .code(code_b),         .p(tmds_d_p[0]), .n(tmds_d_n[0]));
  tmds_output u_out1 (.pixel_clk(pixel_clk), .serial_clk(serial_clk), .code(code_g),         .p(tmds_d_p[1]), .n(tmds_d_n[1]));
  tmds_output u_out2 (.pixel_clk(pixel_clk), .serial_clk(serial_clk), .code(code_r),         .p(tmds_d_p[2]), .n(tmds_d_n[2]));
  tmds_output u_outc (.pixel_clk(pixel_clk), .serial_clk(serial_clk), .code(10'b0000011111), .p(tmds_clk_p),  .n(tmds_clk_n));

  // LEDs show the controls that are pressed.
  assign led_n = {joy_n[4] & start_n & coin_n, joy_n[4:0]};
endmodule

// Shooting game board: three Z80s that share RAM, tiles, 64 sprites and stars.
module shooter_board (
  input  wire       clk, frame,
  input  wire [7:0] px,
  input  wire [8:0] py,
  input  wire       left_n, right_n, fire_n, coin_n, start_n,
  output wire [7:0] color
);
  wire [15:0] address [0:2];
  wire [7:0]  cpu_out [0:2];
  wire [2:0]  read, write;

  // The three CPUs take turns on the shared RAM.
  reg [1:0] turn = 2'd0;
  always @(posedge clk) turn <= turn == 2'd2 ? 2'd0 : turn + 2'd1;
  wire [15:0] bus      = address[turn];
  wire        ram_part = bus[15:13] == 3'b100;             // 8000-9FFF
  wire        io_part  = bus[15:11] == 5'b01101;           // 6800-6FFF
  wire        io_write = write[turn] && io_part && bus[5:3] == 3'b100;  // 6820-6827

  // Interrupt switches at 6820-6822 and the reset of the second and third CPU at 6823
  reg [3:0] control = 4'b0000;
  reg [1:0] irq = 2'b00;
  reg frame_before = 1'b0;
  always @(posedge clk) begin
    frame_before <= frame;
    if (frame && !frame_before) irq <= control[1:0];
    if (io_write && !bus[2]) begin
      control[bus[1:0]] <= cpu_out[turn][0];
      if (!bus[1] && !cpu_out[turn][0]) irq[bus[0]] <= 1'b0;
    end
  end

  wire [4:0] buttons = {fire_n, right_n, left_n, start_n, coin_n};
  wire [7:0] ram_out;
  wire [7:0] shared = ram_part ? ram_out : {3'b111, buttons};
  board_ram u_ram (.clk(clk), .write(write[turn] && ram_part), .address(bus[11:0]), .data(cpu_out[turn]), .out(ram_out));

  z80_cpu u_game    (.clk(clk), .irq(irq[0]), .nmi(1'b0), .data_in(shared), .address(address[0]), .data_out(cpu_out[0]), .read(read[0]), .write(write[0]));
  z80_cpu u_sprites (.clk(clk), .irq(irq[1]), .nmi(1'b0), .data_in(shared), .address(address[1]), .data_out(cpu_out[1]), .read(read[1]), .write(write[1]));
  z80_cpu u_sound   (.clk(clk), .irq(1'b0), .nmi(frame & ~control[2]), .data_in(shared), .address(address[2]), .data_out(cpu_out[2]), .read(read[2]), .write(write[2]));
  arcade_video u_video (.px(px), .py(py), .color(color));
endmodule

module board_ram (
  input wire clk, write,
  input wire [11:0] address,
  input wire [7:0] data,
  output reg [7:0] out
);
  reg [7:0] cells [0:4095];
  always @(posedge clk) begin
    if (write) cells[address] <= data;
    out <= cells[address];
  end
endmodule

// PLACEHOLDER, not a CPU: the emulator behind the virtual display does this work.
// On a real board nothing would run here.
module z80_cpu (
  input  wire clk, irq, nmi,
  input  wire [7:0] data_in,
  output wire [15:0] address,
  output wire [7:0] data_out,
  output wire read, write
);
  assign address = 16'h0000;
  assign data_out = 8'h00;
  assign read = 1'b1;
  assign write = 1'b0;
endmodule

// PLACEHOLDER: colour bars instead of the tile, sprite and star circuits.
module arcade_video (
  input  wire [7:0] px,
  input  wire [8:0] py,
  output wire [7:0] color
);
  assign color = {px[7:6], px[5:3], py[8:6]};
endmodule

// 1280x720 at 60 Hz: 1650 x 750 periods of 74.25 MHz, both syncs positive.
module hdmi_timing (
  input  wire clk,
  output reg  [10:0] x = 11'd0,
  output reg  [9:0]  y = 10'd0,
  output wire hsync, vsync, active
);
  always @(posedge clk)
    if (x == 11'd1649) begin
      x <= 11'd0;
      y <= y == 10'd749 ? 10'd0 : y + 10'd1;
    end else x <= x + 11'd1;
  assign active = x < 11'd1280 && y < 10'd720;
  assign hsync  = x >= 11'd1390 && x < 11'd1430;
  assign vsync  = y >= 10'd725 && y < 10'd730;
endmodule

// DVI 1.0 transition-minimized coding: 8 bits become 10 with balanced ones.
module tmds_encoder (
  input  wire clk, active,
  input  wire [1:0] control,
  input  wire [7:0] data,
  output reg  [9:0] code = 10'b1101010100
);
  wire [3:0] ones = data[0] + data[1] + data[2] + data[3] + data[4] + data[5] + data[6] + data[7];
  wire use_xnor = ones > 4'd4 || (ones == 4'd4 && !data[0]);
  wire [8:0] q;
  assign q[0] = data[0];
  assign q[1] = (q[0] ^ data[1]) ^ use_xnor;
  assign q[2] = (q[1] ^ data[2]) ^ use_xnor;
  assign q[3] = (q[2] ^ data[3]) ^ use_xnor;
  assign q[4] = (q[3] ^ data[4]) ^ use_xnor;
  assign q[5] = (q[4] ^ data[5]) ^ use_xnor;
  assign q[6] = (q[5] ^ data[6]) ^ use_xnor;
  assign q[7] = (q[6] ^ data[7]) ^ use_xnor;
  assign q[8] = !use_xnor;

  wire [3:0] q_ones = q[0] + q[1] + q[2] + q[3] + q[4] + q[5] + q[6] + q[7];
  wire signed [5:0] extra = $signed({1'b0, q_ones, 1'b0}) - 6'sd8;   // ones - zeros
  reg signed [5:0] balance = 6'sd0;
  wire same_sign = (balance > 0 && extra > 0) || (balance < 0 && extra < 0);

  always @(posedge clk)
    if (!active) begin
      balance <= 6'sd0;
      case (control)
        2'b00:   code <= 10'b1101010100;
        2'b01:   code <= 10'b0010101011;
        2'b10:   code <= 10'b0101010100;
        default: code <= 10'b1010101011;
      endcase
    end else if (balance == 0 || extra == 0) begin
      code    <= {~q[8], q[8], q[8] ? q[7:0] : ~q[7:0]};
      balance <= q[8] ? balance + extra : balance - extra;
    end else if (same_sign) begin
      code    <= {1'b1, q[8], ~q[7:0]};
      balance <= balance + (q[8] ? 6'sd2 : 6'sd0) - extra;
    end else begin
      code    <= {1'b0, q[8], q[7:0]};
      balance <= balance - (q[8] ? 6'sd0 : 6'sd2) + extra;
    end
endmodule

`ifdef GOWIN
// 27 MHz x 55 / 4 = 371.25 MHz; divided by 5 = 74.25 MHz pixel clock.
module video_clock (input wire clk, output wire pixel_clk, serial_clk);
  wire locked;
  rPLL #(.FCLKIN("27"), .IDIV_SEL(3), .FBDIV_SEL(54), .ODIV_SEL(2), .DEVICE("GW1NR-9C")) u_pll (
    .CLKIN(clk), .CLKOUT(serial_clk), .LOCK(locked), .RESET(1'b0), .RESET_P(1'b0), .CLKFB(1'b0),
    .FBDSEL(6'b0), .IDSEL(6'b0), .ODSEL(6'b0), .PSDA(4'b0), .DUTYDA(4'b0), .FDLY(4'b0),
    .CLKOUTP(), .CLKOUTD(), .CLKOUTD3());
  CLKDIV #(.DIV_MODE("5")) u_div (.HCLKIN(serial_clk), .RESETN(locked), .CALIB(1'b0), .CLKOUT(pixel_clk));
endmodule

module tmds_output (input wire pixel_clk, serial_clk, input wire [9:0] code, output wire p, n);
  wire bit_out;
  OSER10 u_serial (.Q(bit_out), .PCLK(pixel_clk), .FCLK(serial_clk), .RESET(1'b0),
    .D0(code[0]), .D1(code[1]), .D2(code[2]), .D3(code[3]), .D4(code[4]),
    .D5(code[5]), .D6(code[6]), .D7(code[7]), .D8(code[8]), .D9(code[9]));
  ELVDS_OBUF u_pair (.I(bit_out), .O(p), .OB(n));
endmodule
`else
// For simulation: the board clock is the bit clock, a tenth of it the pixel clock.
module video_clock (input wire clk, output wire pixel_clk, serial_clk);
  reg [3:0] count = 4'd0;
  always @(posedge clk) count <= count == 4'd9 ? 4'd0 : count + 4'd1;
  assign serial_clk = clk;
  assign pixel_clk  = count >= 4'd5;
endmodule

module tmds_output (input wire pixel_clk, serial_clk, input wire [9:0] code, output wire p, n);
  reg [9:0] shift = 10'd0;
  reg last_clk = 1'b0;
  always @(posedge serial_clk) begin
    last_clk <= pixel_clk;
    shift  <= pixel_clk && !last_clk ? code : {1'b0, shift[9:1]};   // bit 0 goes out first
  end
  assign p = shift[0];
  assign n = !shift[0];
endmodule
`endif
