`timescale 1ns/1ps
// Checks the HDMI part: every colour value is coded, decoded again and must
// keep the numbers of ones and zeros on the wire balanced.
module tb;
  reg clk = 0;
  reg active = 0;
  reg [1:0] control = 0;
  reg [7:0] data = 0;
  wire [9:0] code;
  wire [10:0] x;
  wire [9:0] y;
  wire hsync, vsync, visible;
  tmds_encoder encoder (.clk(clk), .active(active), .control(control), .data(data), .code(code));
  hdmi_timing timing (.clk(clk), .x(x), .y(y), .hsync(hsync), .vsync(vsync), .active(visible));

  always #6.734 clk = ~clk;      // 74.25 MHz

  function [7:0] decode(input [9:0] word);
    reg [7:0] q;
    integer k;
    begin
      q = word[9] ? ~word[7:0] : word[7:0];
      decode[0] = q[0];
      for (k = 1; k < 8; k = k + 1) decode[k] = word[8] ? q[k] ^ q[k - 1] : ~(q[k] ^ q[k - 1]);
    end
  endfunction

  integer i, k, balance = 0, hsync_count = 0;
  initial begin
    @(negedge clk);
    if (code !== 10'b1101010100) $fatal(1, "Control code 00");
    active = 1;
    for (i = 0; i < 1024; i = i + 1) begin
      data = i[7:0] ^ {i[9:8], 6'b0};
      @(negedge clk);
      if (decode(code) !== data) $fatal(1, "TMDS code does not decode to its data");
      for (k = 0; k < 10; k = k + 1) balance = balance + (code[k] ? 1 : -1);
      if (balance > 10 || balance < -10) $fatal(1, "TMDS code is not balanced");
    end
    active = 0;
    while (y == 0) begin
      @(negedge clk);
      if (hsync) hsync_count = hsync_count + 1;
    end
    if (hsync_count != 40) $fatal(1, "HSYNC width");
    $display("TMDS coding and 720p line timing checks passed");
    $finish;
  end
endmodule
